import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type GunSonuPaketi, kasaRaporuGirdisi, kasaRaporuMetni } from '@shared/kasa-raporu-metni';
import type { OrderDTO, ZSummary } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Şirket kartıyla ödenen harcama (sahibin isteği, 6 Aralık 2026: "harcamaya kredi kartı da ekle, kasadaki şirket kartı
 * yaz"). Harcamanın ödeme yolu Nakit (varsayılan, eski kayıtlar) ya da Şirket kartı: kartla ödenen kasadan çıkmaz;
 * beklenen nakit, Z'nin harcaması, kasa farkı ve lafmaliyet'in `cashMoves`'u değişmez. Z'de `companyCard`, gövdede ayrı
 * `companyCardExpenses` (alanı bilmeyen eski panel yok sayar, nakit saymaz), gün sonu metninde ayrı blok.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
  updateSettings({ okcProvider: 'kapali' });
});
afterAll(() => h.cleanup());

type Move = { id: string; kind: string; amount: number; description: string; payment?: string; categoryId: number | null; categoryName: string | null };
type CashDay = { day: { id: string } | null; summary: ZSummary | null; movements: Move[] };
const cashDay = () => h.ok<CashDay>('mudur', 'GET', '/cash/day');
const summary = async () => (await cashDay()).summary!;

async function cashSale(qty = 2): Promise<number> {
  const cash = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
  let o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  o = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: h.boot.products.find((p) => p.name === 'Latte')!.id, size: 'M', qty }] });
  await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: cash.id, amount: o.total, given: o.total });
  return o.total;
}

let dayId = '';

describe('Şirket kartıyla harcama: kasa', () => {
  it('nakit harcama eskisi gibi düşer; şirket kartı harcaması beklenen nakdi ve Z harcamasını değiştirmez', async () => {
    const opening = 40000;
    dayId = (await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: opening })).id;
    const sale = await cashSale();
    const before = await summary();
    expect(before.expectedCash).toBe(opening + sale);

    // Ödeme yolu gönderilmeyen harcama (eski istemci) nakittir
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 3000, description: 'Süt (market)' });
    const x1 = await summary();
    expect(x1.expectedCash).toBe(before.expectedCash - 3000);
    expect(x1.cashOut).toBe(3000);
    expect(x1.companyCard).toBeUndefined();

    // Açıkça nakit de aynı
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 1000, description: 'Buz', payment: 'nakit' });
    const x2 = await summary();
    expect(x2.expectedCash).toBe(before.expectedCash - 4000);
    expect(x2.cashOut).toBe(4000);

    // Şirket kartı harcaması yokken gövdede alan yok (eski gövde aynı), metinde blok yok
    const plain = await h.ok<Record<string, unknown>>('patron', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    expect('companyCardExpenses' in plain).toBe(false);
    const g0 = kasaRaporuGirdisi(plain as unknown as GunSonuPaketi, { isletme: 'Kafe', by: 'AsilPOS' });
    expect(kasaRaporuMetni(g0.rapor, g0.meta)).not.toContain('Şirket kartı');

    // Şirket kartı: kasadan çıkmaz
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 125000, description: 'Kahve makinesi servisi', payment: 'sirket_karti' });
    const x3 = await summary();
    expect(x3.expectedCash).toBe(x2.expectedCash);
    expect(x3.cashOut).toBe(4000);
    expect(x3.companyCard).toBe(125000);

    const moves = (await cashDay()).movements;
    expect(moves.map((m) => [m.description, m.payment])).toEqual([
      ['Süt (market)', 'nakit'],
      ['Buz', 'nakit'],
      ['Kahve makinesi servisi', 'sirket_karti'],
    ]);
    // Denetim kaydı ödeme yolunu söyler
    const audit = await h.ok<{ action: string; message: string; data: { payment?: string } | null }[]>('patron', 'GET', '/admin/audit?limit=50');
    const card = audit.find((a) => a.action === 'cash.harcama' && a.message.includes('Kahve makinesi servisi'));
    expect(card?.message).toContain('şirket kartıyla harcama');
    expect(card?.data).toMatchObject({ payment: 'sirket_karti' });
  });

  it('ödeme yolu yalnız harcamada: teslim ve girişte şirket kartı 400', async () => {
    for (const body of [
      { kind: 'teslim', amount: 1000, description: '', recipientName: 'Banka', payment: 'sirket_karti' },
      { kind: 'giris', amount: 1000, description: '', payment: 'sirket_karti' },
    ]) {
      const r = await h.call<{ code: string }>('patron', 'POST', '/cash/movements', body);
      expect([r.status, r.json.code], body.kind).toEqual([400, 'payment_not_allowed']);
    }
    const r = await h.call<{ code: string }>('patron', 'POST', '/cash/movements', { kind: 'harcama', amount: 1000, description: 'x', payment: 'havale' });
    expect(r.status).toBe(422);
  });

  it('kategori listesi varken şirket kartı harcamasında kategori zorunlu; nakitte isteğe bağlı kalır', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('lafmaliyet.expenseCategories', { at: Date.now(), attemptAt: Date.now(), items: [{ id: 7, name: 'Bakım onarım', section: 'genel' }], lastError: null, lastErrorAt: null });
    const r = await h.call<{ code: string }>('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 20000, description: 'Lamba', payment: 'sirket_karti' });
    expect([r.status, r.json.code]).toEqual([400, 'category_required']);
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 20000, description: 'Lamba', payment: 'sirket_karti', categoryId: 7 });
    await h.ok('kasa', 'POST', '/cash/movements', { kind: 'harcama', amount: 500, description: 'Peçete' });
    const s = await summary();
    expect(s.companyCard).toBe(145000);
    expect(s.cashOut).toBe(4500);
  });

  it('gün sonu: sayım beklenen nakitle tutar (kart harcaması farka girmez); Z ve panel gövdesi', async () => {
    const before = await summary();
    const closed = await h.ok<{ summary: ZSummary }>('mudur', 'POST', '/cash/day/close', { countedCash: before.expectedCash });
    expect(closed.summary.cashDiff).toBe(0);
    expect(closed.summary.cashOut).toBe(4500);
    expect(closed.summary.companyCard).toBe(145000);

    const body = await h.ok<{
      z: { cashOut: number; expectedCash: number; cashDiff: number | null; cashIn: number };
      cashMoves: { id: string; kind: string; amount: number; description: string }[];
      companyCardExpenses?: { id: string; amount: number; description: string; at: string; categoryId: number | null }[];
    }>('patron', 'GET', `/sync/lafmaliyet/gun/${dayId}`);
    // `cashMoves` yalnız kasadan çıkanlar: Σharcama = cashOut (eski panel kart harcamasını nakit sayamaz)
    expect(body.cashMoves.map((m) => m.description)).toEqual(['Süt (market)', 'Buz', 'Peçete']);
    expect(Math.round(body.z.cashOut * 100)).toBe(Math.round(body.cashMoves.filter((m) => m.kind === 'harcama').reduce((a, m) => a + m.amount * 100, 0)));
    expect(body.z.cashDiff).toBe(0);
    expect(Math.round(body.z.expectedCash * 100)).toBe(before.expectedCash);
    // Şirket kartı ayrı alanda, kategorisiyle
    expect(body.companyCardExpenses?.map(({ amount, description, categoryId }) => ({ amount, description, categoryId }))).toEqual([
      { amount: 1250, description: 'Kahve makinesi servisi', categoryId: null },
      { amount: 200, description: 'Lamba', categoryId: 7 },
    ]);
    expect(body.companyCardExpenses!.map((m) => Object.keys(m).sort())).toContainEqual(['amount', 'at', 'categoryId', 'description', 'id']);
    const ids = new Set(body.cashMoves.map((m) => m.id));
    expect(body.companyCardExpenses!.some((m) => ids.has(m.id))).toBe(false);

    // Gün sonu metni: Kasa bloğu yalnız nakit; şirket kartı ayrı blok
    const girdi = kasaRaporuGirdisi(body as unknown as GunSonuPaketi, { isletme: 'Kafe', by: 'AsilPOS' });
    expect(girdi.rapor.cashOut).toBe(45);
    const text = kasaRaporuMetni(girdi.rapor, girdi.meta);
    expect(text).toContain('*Şirket kartı*\nHarcama (kasadan çıkmadı): ');
    expect(text).toContain('Kahve makinesi servisi');
    expect(text.split('*Şirket kartı*')[0]).not.toContain('Kahve makinesi servisi');
  });

  it('eski kayıt (sütun varsayılanı) nakit sayılır', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const rows = db.select().from(schema.cashMovements).where(eq(schema.cashMovements.description, 'Süt (market)')).all();
    expect(rows.map((r) => r.payment)).toEqual(['nakit']);
  });
});

describe('Şirket kartıyla harcama: ekran', () => {
  const root = join(__dirname, '..');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

  it('gün sonu satırı kart harcamasını nakitten ayrı yazar', async () => {
    const { movesLine } = await load('src/pages/cash/DayCloseFlow.tsx');
    const line = movesLine([
      { kind: 'harcama', amount: 3000, recipientName: null },
      { kind: 'harcama', amount: 125000, recipientName: null, payment: 'sirket_karti' },
      { kind: 'teslim', amount: 2000, recipientName: 'Banka' },
    ]);
    expect(line).toBe('1 harcama ₺30,00 · 1 şirket kartı harcaması ₺1.250,00 · 1 teslim ₺20,00 (Banka)');
  });
});
