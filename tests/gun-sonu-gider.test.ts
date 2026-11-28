import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tl } from '@shared/money';
import type { OrderDTO, ZSummary } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Giderler gün sonu penceresinden de girilir (sahibin isteği, 28 Kasım 2026): gün sonu penceresi açıkken unutulan harcama
 * ve teslim pencere kapanmadan eklenir. Kayıt tek yoldan (Kasa'nın hareket penceresi, `POST /cash/movements`: yetki,
 * denetim, açık gün kuralı sunucuda); beklenen nakit ve Z sunucuda yeniden hesaplanır, hareket lafmaliyet gövdesine var
 * olan `cashMoves` satırıyla gider (sözleşme değişmez). Kör kasa (`kasa.rakam` yok) gider ekler ama rakam almaz. Girilmiş
 * sayım silinmez: fark yeni beklenen nakde göre yeniden hesaplanır (CashCount, e2e/flows.mjs).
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
// Bileşenler (.tsx) yol değişkeniyle yüklenir: testlerin tsconfig'i (sunucu) JSX ve DOM tiplerini derlemez, vitest çizer
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

type Move = { id: string; kind: string; amount: number; description: string; userName: string | null; createdAt: number; recipientName?: string | null };
type CashDay = { day: { id: string } | null; summary: ZSummary | null; movements: Move[]; blind: boolean; shiftCounts: unknown[] };
const cashDay = (who: string) => h.ok<CashDay>(who, 'GET', '/cash/day');
const expected = async () => (await cashDay('mudur')).summary!.expectedCash;
const auditCount = async (action: string) => (await h.ok<{ action: string }[]>('patron', 'GET', '/admin/audit?limit=200')).filter((a) => a.action === action).length;

/** Kör kasada hiçbir yoldan dolu gitmemesi gereken kasa rakamları (ara rapor, beklenen nakit, ciro, fark) */
const CASH_NUMBERS = new Set(['summary', 'lafmaliyet', 'expectedCash', 'netSales', 'cashSales', 'byZField', 'payments', 'cashDiff', 'grossSales', 'expected', 'diff', 'shiftDiff']);
/** Yanıtta (iç içe) değeri dolu kasa rakamı alanları: kör kasaya giden veride boş olmalı (yok ya da null) */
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

let dayId = '';
let opening = 0;

async function cashSale(qty = 2): Promise<number> {
  const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, size: 'M', qty }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: o.total, given: o.total });
  return o.total;
}

describe('Gün sonu penceresinden gider: sunucu', () => {
  it('gün sonu öncesi eklenen harcama ve teslim beklenen nakdi hemen düşürür; tek kayıt yolu, denetime bir kez', async () => {
    opening = 50000;
    dayId = (await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: opening })).id;
    const sale = await cashSale();
    const before = await expected();
    expect(before).toBe(opening + sale);
    const audits = await auditCount('cash.harcama');

    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 12550, description: 'Buz (market)' });
    const x1 = (await cashDay('mudur')).summary!;
    expect(x1.expectedCash).toBe(before - 12550);
    expect(x1.cashOut).toBe(12550);
    expect(await auditCount('cash.harcama')).toBe(audits + 1);

    await h.ok('patron', 'POST', '/cash/movements', { kind: 'teslim', amount: 20000, description: 'Akşam teslimi', recipientName: 'Banka' });
    const x2 = (await cashDay('mudur')).summary!;
    expect(x2.expectedCash).toBe(before - 12550 - 20000);
    expect(x2.handedOver).toBe(20000);
    const rows = (await cashDay('mudur')).movements;
    expect(rows.map((m) => [m.kind, m.amount, m.description, m.userName])).toEqual([
      ['harcama', 12550, 'Buz (market)', 'Kasa'],
      ['teslim', 20000, 'Akşam teslimi', 'Patron'],
    ]);
  });

  it('kör kasa: gider ekleyen kasiyere beklenen nakit, ara rapor ve toplam hiçbir alanda dönmez', async () => {
    const res = await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 4000, description: 'Süt' });
    expect(res).toEqual({ ok: true });
    const blind = await cashDay('kasa');
    expect(blind.blind).toBe(true);
    expect(blind.summary).toBeNull();
    // Hareketin kendisi (kasiyerin girdiği tutar) listede; kasa rakamı alanı yok
    expect(blind.movements.at(-1)).toMatchObject({ kind: 'harcama', amount: 4000, description: 'Süt', userName: 'Kasa' });
    expect(cashNumbersIn(blind)).toEqual([]);
    // Rakam gören yönetici aynı anda yeni beklenen nakdi görür
    expect((await cashDay('mudur')).summary!.cashOut).toBe(12550 + 4000);
  });

  it('kasa.hareket yetkisi olmayan (garson) ekleyemez: 403, hareket yazılmaz', async () => {
    const n = (await cashDay('mudur')).movements.length;
    const r = await h.call<{ code: string }>('garson', 'POST', '/cash/movements', { kind: 'harcama', amount: 1000, description: 'Deneme' });
    expect(r.status).toBe(403);
    expect((await cashDay('mudur')).movements.length).toBe(n);
  });

  it('sayımdan sonra eklenen gider: aynı sayımla fark yeni beklenen nakde göre; Z ve ladmin gövdesinde satır', async () => {
    // Kasiyer çekmeceyi saydı (unutulan ₺75 fiş çekmecede yok), sonra gideri gün sonu penceresinden ekledi
    const before = await expected();
    const counted = before - 7500;
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 7500, description: 'Unutulan fiş: temizlik' });
    // Kör kasiyer kapatır: yanıtta özet ve lafmaliyet gövdesi yok
    const closed = await h.ok<{ day: { id: string }; summary: unknown; lafmaliyet: unknown; blind: boolean }>('kasa', 'POST', '/cash/day/close', { countedCash: counted });
    expect(closed).toMatchObject({ summary: null, lafmaliyet: null, blind: true });
    expect(cashNumbersIn(closed)).toEqual([]);

    const z = await h.ok<{ summary: ZSummary; movements: Move[] }>('mudur', 'GET', `/cash/days/${dayId}`);
    expect(z.summary.expectedCash).toBe(before - 7500);
    expect(z.summary.cashDiff).toBe(0);
    expect(z.summary.cashOut).toBe(12550 + 4000 + 7500);
    expect(z.summary.handedOver).toBe(20000);
    expect(z.movements.map((m) => m.description)).toContain('Unutulan fiş: temizlik');

    // ladmin'e (lafmaliyet) giden gün paketi: var olan `cashMoves` satırı ve Z alanları (TL); yeni alan yok
    const body = await h.ok<{ z: { cashOut: number; handedOver: number; expectedCash: number; cashDiff: number | null }; cashMoves: { kind: string; amount: number; description: string }[] }>(
      'patron',
      'GET',
      `/sync/lafmaliyet/gun/${dayId}`,
    );
    expect(body.cashMoves).toContainEqual(expect.objectContaining({ kind: 'harcama', amount: 75, description: 'Unutulan fiş: temizlik' }));
    expect(body.cashMoves.map((m) => Object.keys(m).sort())).toContainEqual(['amount', 'at', 'categoryId', 'description', 'id', 'kind']);
    const sumTL = (kind: string) => Math.round(body.cashMoves.filter((m) => m.kind === kind).reduce((a, m) => a + m.amount * 100, 0));
    expect(Math.round(body.z.cashOut * 100)).toBe(sumTL('harcama'));
    expect(Math.round(body.z.handedOver * 100)).toBe(sumTL('teslim'));
    expect(Math.round(body.z.expectedCash * 100)).toBe(before - 7500);
    expect(body.z.cashDiff).toBe(0);
  });

  it('gün kapandıktan sonra eklenemez: 409 day_closed (rakam gören de)', async () => {
    for (const who of ['kasa', 'patron']) {
      const r = await h.call<{ code: string }>(who, 'POST', '/cash/movements', { kind: 'harcama', amount: 1000, description: 'Geç kalan fiş' });
      expect([r.status, r.json.code], who).toEqual([409, 'day_closed']);
    }
    const z = await h.ok<{ summary: ZSummary; movements: Move[] }>('mudur', 'GET', `/cash/days/${dayId}`);
    expect(z.movements.map((m) => m.description)).not.toContain('Geç kalan fiş');
  });
});

describe('Gün sonu penceresinden gider: arayüz', () => {
  type Props = Record<string, unknown>;
  const move = (over: Partial<Move>): Move => ({ id: over.description ?? 'm', kind: 'harcama', amount: 12550, description: 'Buz (market)', userName: 'Kasa', createdAt: Date.UTC(2026, 10, 28, 17, 40), ...over });
  const MOVES = [move({}), move({ id: 't', kind: 'teslim', amount: 20000, description: 'Akşam teslimi', recipientName: 'Patron' })];

  it('"Harcama ekle" ve "Teslim ekle" yalnız hareket yetkisiyle; günün satırları (kim, ne, kime, tutar) karoların altında', async () => {
    const { DayCloseSummary } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { DayCloseSummary: FC<Props> };
    const withAdd = renderToStaticMarkup(createElement(DayCloseSummary, { summary: null, movements: MOVES, shiftCounts: [], lafmaliyet: true, onAdd: () => {} }));
    expect(withAdd).toContain('Harcama ekle');
    expect(withAdd).toContain('Teslim ekle');
    expect(withAdd).toContain('Kasa hareketleri');
    for (const s of ['Buz (market)', 'Akşam teslimi', 'Kime: Patron', tl(12550), tl(20000)]) expect(withAdd, s).toContain(s);
    const noAdd = renderToStaticMarkup(createElement(DayCloseSummary, { summary: null, movements: [], shiftCounts: [], lafmaliyet: false }));
    expect(noAdd).not.toContain('Harcama ekle');
    expect(noAdd).not.toContain('Teslim ekle');
    expect(noAdd).toContain('Bugün kasa hareketi girilmedi');
  });

  it('kör kasa: pencerenin karoları ve yeni liste ciro, beklenen nakit ve ara rapor göstermez', async () => {
    const { DayCloseSummary } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { DayCloseSummary: FC<Props> };
    const html = renderToStaticMarkup(createElement(DayCloseSummary, { summary: null, movements: MOVES, shiftCounts: [], lafmaliyet: true, onAdd: () => {} }));
    for (const s of ['Beklenen nakit', 'Net ciro', 'Adisyon']) expect(html, s).not.toContain(s);
  });

  it('rakam gören: "Beklenen nakit" karosu yeni özetle değişir', async () => {
    const { DayCloseSummary } = (await load('src/pages/cash/DayCloseSummary.tsx')) as { DayCloseSummary: FC<Props> };
    const z = (await h.ok<{ summary: ZSummary }>('mudur', 'GET', `/cash/days/${dayId}`)).summary;
    const after = { ...z, expectedCash: z.expectedCash - 5000, cashOut: z.cashOut + 5000 };
    const a = renderToStaticMarkup(createElement(DayCloseSummary, { summary: z, movements: MOVES, shiftCounts: [], lafmaliyet: false, onAdd: () => {} }));
    const b = renderToStaticMarkup(createElement(DayCloseSummary, { summary: after, movements: MOVES, shiftCounts: [], lafmaliyet: false, onAdd: () => {} }));
    expect(a).toContain('Beklenen nakit');
    expect(a).toContain(tl(z.expectedCash));
    expect(b).toContain(tl(z.expectedCash - 5000));
    expect(b).not.toContain(tl(z.expectedCash));
  });

  it('girilmiş sayım yerinde kalır, fark yeni beklenen nakde göre hesaplanır; kör sayımda beklenen ve fark yok', async () => {
    const { CashCount, signedTL } = (await load('src/pages/cash/CashCount.tsx')) as { CashCount: FC<Props>; signedTL: (k: number) => string };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const qc = new QueryClient();
    qc.setQueryData(['bootstrap'], h.boot);
    const z = (await h.ok<{ summary: ZSummary }>('mudur', 'GET', `/cash/days/${dayId}`)).summary;
    const counted = z.expectedCash - 5000;
    // Aynı sayım (CashPage'in `count`'u pencere açıkken korunur), iki özet: gider eklenmeden önce ve sonra
    const value = { countedCash: counted, banknotes: {}, methodCounts: {}, touched: true };
    const render = (summary: ZSummary | null) => renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(CashCount, { summary, value, onChange: () => {} })));
    const before = render(z);
    const after = render({ ...z, expectedCash: z.expectedCash - 5000 });
    expect(before).toContain(tl(counted));
    expect(before).toContain(signedTL(-5000));
    expect(before).toContain('Kasada eksik');
    expect(after).toContain(tl(counted));
    expect(after).toContain('Kasa tuttu');
    const blind = render(null);
    expect(blind).toContain(tl(counted));
    expect(blind).not.toContain(tl(z.expectedCash));
    expect(blind).not.toContain('Kasada eksik');
  });

  it('rehberde sayımdan önce "Gün içindeki harcama ve teslimleri girin" adımı', async () => {
    const { DAY_CLOSE_STEPS } = (await load('src/pages/cash/DayCloseGuide.tsx')) as { DAY_CLOSE_STEPS: { title: string; detail: string }[] };
    const titles = DAY_CLOSE_STEPS.map((s) => s.title);
    const moves = titles.indexOf('Gün içindeki harcama ve teslimleri girin');
    const count = titles.indexOf('Çekmecedeki nakdi sayın');
    expect(moves).toBeGreaterThan(0);
    expect(count).toBe(moves + 1);
    expect(DAY_CLOSE_STEPS[moves].detail).toMatch(/“Harcama ekle” ve “Teslim ekle”/);
  });

  it('tek kayıt yolu: gün sonu penceresi şeridin hareket penceresini açar, ikinci istek yazılmaz; düğmeler yalnız kasa.hareket ile', () => {
    const page = read('src/pages/cash/CashPage.tsx');
    expect(page).toMatch(/<DayCloseSummary [^>]*onAdd=\{day && can\('kasa\.hareket'\) \? openMove : undefined\}/);
    const posts = ['src/pages/cash/CashPage.tsx', 'src/pages/cash/DayCloseSummary.tsx', 'src/pages/cash/Movements.tsx'].map((p) => (read(p).match(/'\/cash\/movements'/g) ?? []).length);
    expect(posts).toEqual([1, 0, 0]);
  });

  it('e2e taraması gün sonu penceresini ve üstündeki harcama penceresini kör kasada ve rakam görende tarar', () => {
    const sweep = read('e2e/run.mjs');
    expect(sweep).toMatch(/const dayCloseExpense = state\('\/kasa\?gunsonu=1', 'harcama-ekle'/);
    const block = (role: string) => sweep.slice(sweep.indexOf(`  ${role}: [`), sweep.indexOf('],', sweep.indexOf(`  ${role}: [`)) + 2);
    expect(sweep.match(/dayCloseExpense,/g)?.length).toBeGreaterThanOrEqual(2);
    expect(block('kasa')).toContain('dayCloseExpense');
  });
});
