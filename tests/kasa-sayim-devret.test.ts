import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { istanbulParts } from '@shared/time';
import type { OrderDTO, ZSummary } from '@shared/types';
import { emptyCount } from '../src/lib/cashCount';
import { type Harness, PINS, startApp } from './harness';

/**
 * KT1-PR2 (docs/KALANLAR.md; tasarım: kasa kapanışı, teslim ve devir §5 PR2):
 * - Sayımsız kapanan günün sayımı Kasa'dan girilir: GET /cash/day yalnız ekleme olarak `closedToday.needsCount` ve
 *   `countDue` (otomatik gün sonu 05:00'ten sonra kapattıysa "Günü aç" kartı için) gönderir; girilen sayım kasa zincirini
 *   tamamlar (sonraki açılışın beklenen tutarı). Kör kasada beklenen nakit ve fark sızmaz.
 * - Rapor yetkisi olmayan kasiyer ilk föyü yalnız son kapanan güne girer; daha eski gün yetkili onayı ister (sorun 11).
 * - "Kasayı devret" (vardiya devri) sadeleşti; dünden açık kalan günde (05:00'ten sonra) devir reddi korunur.
 */
const root = join(__dirname, '..');
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

let h: Harness;
beforeAll(async () => {
  h = await startApp();
  // Gerçek günler: kurulum modu ve eğitim yazarkasası kapalı (eğitim günü devir vermez, sayımı sorulmaz)
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});
afterAll(() => h.cleanup());

type Day = { id: string; zNo: number; date: string; closedAt: number | null };
type CashDay = {
  day: Day | null;
  summary: ZSummary | null;
  blind: boolean;
  closedToday?: (Day & { needsCount?: boolean }) | null;
  countDue?: Day | null;
  opening?: { suggested?: number; check?: true } | null;
};
type Audit = { action: string; severity: string; message: string; userName: string | null; approverName: string | null };
const cashDay = (who: string) => h.ok<CashDay>(who, 'GET', '/cash/day');
const audits = async (action: string) => (await h.ok<Audit[]>('patron', 'GET', '/admin/audit?limit=300')).filter((a) => a.action === action);
const row = async (id: string) => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.businessDays).where(eq(schema.businessDays.id, id)).get()!;
};
/** Kör kasaya giden yanıtta kasa rakamı yok: beklenen, sayılan, fark ve ara rapor alanları */
const CASH_NUMBERS = /expectedCash|cashDiff|countedCash|"expected"|netSales/;
const at = async <T>(ms: number, fn: () => Promise<T>): Promise<T> => {
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => ms);
  try {
    return await fn();
  } finally {
    clock.mockRestore();
  }
};
const cashSale = async () => {
  const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, size: 'M', qty: 1 }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: o.total, given: o.total });
  return o.total;
};

const DAY = 86400_000;
let older = '';
let autoClosed = '';

describe('sayımsız kapanan gün: sayım Kasa’dan', () => {
  it('otomatik gün sonundan sonra (05:00 geçti) "Günü aç" için countDue gelir; kör kasada rakam yok', async () => {
    const now = Date.now();
    // Önceki gün: sayımsız kapandı, ardından başka bir gün geldi (daha eski föy)
    older = await at(now - 3 * DAY, async () => (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 30000 })).id);
    await at(now - 3 * DAY + 3_600_000, () => h.ok('kasa', 'POST', '/cash/day/close', { countedCash: null }));
    // Dün açılan gün gece 05:00'i geçti: devir reddedilir (bilinçli kural, tests/vardiya-sayim.test.ts), gün otomatik kapanır
    autoClosed = await at(now - DAY, async () => (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 50000 })).id);
    const stale = await h.call<{ code: string }>('kasa', 'POST', '/cash/shift-counts', { countedCash: 50000 });
    expect([stale.status, stale.json.code]).toEqual([409, 'stale_day']);
    const p = istanbulParts(now);
    const tick = now - (p.minute % 30) * 60_000;
    await h.ok('patron', 'PUT', '/admin/settings', { autoDayEnd: true, autoDayEndHour: p.hour + (p.minute >= 30 ? 0.5 : 0) });
    try {
      (await import('../server/jobs')).autoDayEndTick(tick);
    } finally {
      await h.ok('patron', 'PUT', '/admin/settings', { autoDayEnd: false });
    }
    expect((await row(autoClosed)).closedAt).not.toBeNull();
    expect((await row(autoClosed)).countedCash).toBeNull();

    const blind = await cashDay('kasa');
    expect(blind.day).toBeNull();
    // Bugün kapanmış gün yok: kart "Günü aç"; sayımsız kapanan son gün countDue
    expect(blind.closedToday).toBeNull();
    expect(blind.countDue).toMatchObject({ id: autoClosed });
    expect(JSON.stringify(blind)).not.toMatch(CASH_NUMBERS);
    // Sayılmamış son gün devir vermez: açılış önerisi yok
    expect((await cashDay('mudur')).opening ?? null).toBeNull();
  });

  it('rapor yetkisi olmayan kasiyer ilk föyü yalnız son kapanan güne girer; eskisi yetkili onayı ister (sorun 11)', async () => {
    const before = await row(older);
    const denied = await h.call<{ code: string }>('kasa', 'POST', `/cash/days/${older}/count`, { countedCash: 30000 });
    expect([denied.status, denied.json.code]).toEqual([403, 'approval_required']);
    expect(await row(older)).toEqual(before);
    // Yetkili PIN'iyle girilir: ilk sayım olarak yazılır (düzeltme değil), onaylayan denetimde
    await h.ok('kasa', 'POST', `/cash/days/${older}/count`, { countedCash: 30000, approverPin: PINS.mudur });
    expect((await row(older)).countedCash).toBe(30000);
    expect((await row(older)).recountReason).toBeNull();
    const a = (await audits('day.count'))[0];
    expect(a).toMatchObject({ userName: 'Kasa', approverName: 'Müdür' });
  });

  it('kasiyer son günün sayımını girer: yanıtta rakam yok, zincir tamamlanır (sonraki açılışın beklenen tutarı)', async () => {
    const res = await h.ok<{ day: Day; summary: ZSummary | null; blind: boolean }>('kasa', 'POST', `/cash/days/${autoClosed}/count`, { countedCash: 48000 });
    expect(res.summary).toBeNull();
    expect(res.blind).toBe(true);
    expect(JSON.stringify(res)).not.toMatch(CASH_NUMBERS);
    expect((await row(autoClosed)).countedCash).toBe(48000);
    const after = await cashDay('kasa');
    expect(after.countDue ?? null).toBeNull();
    // Kör kasiyere yalnız "beklenen var, sayın"; rakam gören beklenen açılışı görür
    expect(after.opening).toEqual({ check: true });
    expect((await cashDay('mudur')).opening).toMatchObject({ suggested: 48000, fromDate: (await row(autoClosed)).date });
    // Kaydedilmiş sayımı değiştirmek yine yetkili onayı ister
    const recount = await h.call<{ code: string }>('kasa', 'POST', `/cash/days/${autoClosed}/count`, { countedCash: 47000 });
    expect([recount.status, recount.json.code]).toEqual([403, 'approval_required']);
  });

  it('bugünün sayımsız gün sonu: closedToday.needsCount; yalnız nakit girilir, kapanıştaki slip tutarları kalır', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 48000 });
    await cashSale();
    const card = h.boot.paymentMethods.find((m) => m.name === 'Kredi kartı')!.id;
    const closed = await h.ok<{ day: Day }>('kasa', 'POST', '/cash/day/close', { countedCash: null, cashCounts: { [`m:${card}`]: 12000 }, note: 'Şimdi sayamıyorum' });
    const blind = await cashDay('kasa');
    expect(blind.closedToday).toMatchObject({ id: closed.day.id, needsCount: true });
    expect(blind.countDue).toMatchObject({ id: closed.day.id });
    expect(JSON.stringify(blind)).not.toMatch(CASH_NUMBERS);
    // Eski son gün artık son değil: kasiyer giremez (ilk sayım olsa da)
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.update(schema.businessDays).set({ countedCash: null }).where(eq(schema.businessDays.id, autoClosed)).run();
    expect((await h.call('kasa', 'POST', `/cash/days/${autoClosed}/count`, { countedCash: 48000 })).status).toBe(403);
    // Rapor yetkisi olan doğrudan girer
    await h.ok('mudur', 'POST', `/cash/days/${autoClosed}/count`, { countedCash: 48000 });

    // "Sayımı şimdi gir": ödeme türü tutarı gönderilmez, not yazılmadı
    await h.ok('kasa', 'POST', `/cash/days/${closed.day.id}/count`, { countedCash: 52000 });
    const r = await row(closed.day.id);
    expect(r.countedCash).toBe(52000);
    expect(r.cashCounts).toEqual({ [`m:${card}`]: 12000 });
    expect(r.note).toBe('Şimdi sayamıyorum');
    expect((await cashDay('kasa')).closedToday).toMatchObject({ id: closed.day.id, needsCount: false });
    // Föy (ödeme türleri gönderilir) eskisi gibi listeyi yerine koyar
    await h.ok('mudur', 'POST', `/cash/days/${closed.day.id}/count`, { countedCash: 52000, methodCounts: {} });
    expect((await row(closed.day.id)).cashCounts).toEqual({});
    // Eğitim günü (kurulum modu) de sorulur: föy orada da açık, devri yalnız gerçek gün verir
    db.update(schema.businessDays).set({ countedCash: null, trainingDay: true }).where(eq(schema.businessDays.id, closed.day.id)).run();
    const training = await cashDay('kasa');
    expect(training.closedToday?.needsCount).toBe(true);
    expect(training.countDue).toMatchObject({ id: closed.day.id });
    db.update(schema.businessDays).set({ countedCash: 52000, trainingDay: false }).where(eq(schema.businessDays.id, closed.day.id)).run();
  });
});

describe('Kasayı devret (istemci)', () => {
  it('ad ve düğme: devralan seçilmezse "Ara sayımı kaydet"', async () => {
    const m = await load('src/pages/cash/ShiftHandover.tsx');
    expect(m.HANDOVER_TITLE).toBe('Kasayı devret');
    expect(m.HANDOVER_SUB).toBe('Kasiyer değişirken; gün sonu değil');
    expect(m.handoverSaveLabel('')).toBe('Ara sayımı kaydet');
    expect(m.handoverSaveLabel('u1')).toBe('Kasayı devret');
  });

  it('banknot sayımı açıkken de devir sayımı toplam tutarla açılır (Adet adet sekmesi kalır)', async () => {
    const { CashCount } = (await load('src/pages/cash/CashCount.tsx')) as { CashCount: FC<Record<string, unknown>> };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const render = (props: Record<string, unknown>) => {
      const qc = new QueryClient();
      qc.setQueryData(['bootstrap'], { ...h.boot, settings: { ...h.boot.settings, banknoteCount: true } });
      return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(CashCount, { summary: null, value: emptyCount(), onChange: () => {}, cashOnly: true, ...props })));
    };
    const devret = render({ defaultMode: 'toplam' });
    expect(devret).toContain('Adet adet');
    expect(devret).toContain('Çekmecedeki nakit');
    expect(devret).not.toContain('adedi');
    // Verilmezse eski kural: yeni sayım adet adet
    expect(render({})).toContain('adedi');
    // "Sayımı şimdi gir" kör sayımı: yalnız nakit, farkın yeri yöneticinin ekranı ve Z raporu
    expect(render({ blindNote: 'yöneticinin ekranında ve Z raporunda' })).toContain('yöneticinin ekranında ve Z raporunda');
    // Kasa rakamını gören ama rapor yetkisi olmayan (vardiya sorumlusu): "görünmez" demez, fark kayıttan sonra gelir
    const rakam = render({ blindNote: 'yöneticinin ekranında ve Z raporunda', afterSave: true });
    expect(rakam).toContain('Beklenen tutar ve fark kayıttan sonra gösterilir');
    expect(rakam).not.toContain('Kör sayım');
    expect(rakam).not.toContain('görünmez');
  });
});
