import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Eğitim gününün damgası (KP-19/2) banka gün sonuyla basılan Z'de: Pavo'da gün sonu alınınca kasa ekranı kapanan günün Z'sini
 * banka kâğıdıyla birlikte basar (`takeEodSlip`, `reprintEodSlip`; src/lib/after-payment.tsx `printBankEodSlip`). Kâğıdın Z'si
 * günün işaretini (`business_days.trainingDay`) Siparişler'in dökümüyle aynı koşulla taşır: yalnız eğitim gününde ve fişin
 * dili Türkçe değilken (Türkiye'nin İngilizce mağazası). Türkiye'nin (Pavo, Türkçe fiş) yanıtı ve kâğıdı bugünkü gibi. Günün
 * değişim sayısı da (yalnız mağazada, varsa) kâğıda geçer
 */
let h: Harness;
const GUN = 'egitim-gunu';
/** Dili İngilizce seçilmiş Türkiye mağazası: yazarkasa (Pavo) açık */
const TR_EN = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'en', ozellikler: ['barkod', 'stok', 'iade'] };
const DAMGA = 'rc-stamp';

type Slip = { batchNo: string; z: ({ date: string; zNo: number; closedAt: number | null; summary: unknown; exchanges?: number } & { trainingDay?: true }) | null };
const kagit = async () => (await h.ok<{ slip: Slip }>('mudur', 'POST', '/okc/eod/slip', { again: true })).slip;

async function gunIsareti(trainingDay: boolean | null) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.update(schema.businessDays).set({ trainingDay }).where(eq(schema.businessDays.id, GUN)).run();
}

beforeAll(async () => {
  h = await startApp();
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const { computeSummary } = await import('../server/services/days');
  const { setSyncState, updateSettings } = await import('../server/lib/settings');
  // Kapanmış eğitim günü ve onun banka gün sonu (Pavo)
  db.insert(schema.businessDays).values({ id: GUN, date: '2026-12-01', zNo: 900, openedAt: Date.now() - 2 * 86_400_000, closedAt: Date.now() - 86_400_000, trainingDay: true }).run();
  const gun = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, GUN)).get()!;
  db.update(schema.businessDays).set({ summary: computeSummary(db, gun) }).where(eq(schema.businessDays.id, GUN)).run();
  updateSettings({ okcProvider: 'pavo' });
  setSyncState('pavo.eod.last', {
    at: Date.now(),
    dayId: GUN,
    trigger: 'otomatik',
    status: 'ok',
    errorCode: null,
    message: null,
    batchNo: '000900',
    deviceDateTime: null,
    grandTotalKurus: 0,
    acquirers: [],
    dayCardKurus: 0,
    prevBatchNo: null,
  });
});
afterAll(() => h.cleanup());

describe('banka gün sonuyla basılan Z’de günün eğitim işareti', () => {
  it('Türkiye kasasında (Pavo, fiş Türkçe) Z’nin alanları bugünkü gibi: eğitim gününde de işaret yok', async () => {
    const slip = await kagit();
    expect(slip.batchNo).toBe('000900');
    expect(Object.keys(slip.z!)).toEqual(['date', 'zNo', 'closedAt', 'summary']);
    expect(slip.z).toMatchObject({ date: '2026-12-01', zNo: 900 });
  });

  it('fişi Türkçe olmayan şubede yalnız eğitim gününde; gerçek ve işaretsiz günde yok', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(profilHaber(TR_EN)).toBe('uygulandi');
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    expect((await kagit()).z!.trainingDay).toBe(true);
    for (const isaret of [false, null]) {
      await gunIsareti(isaret);
      expect(Object.keys((await kagit()).z!)).toEqual(['date', 'zNo', 'closedAt', 'summary']);
    }
    await gunIsareti(true);
    expect((await kagit()).z!.trainingDay).toBe(true);
  });

  it('günün değişim sayısı yalnız değişimi olan günde gelir (gün raporundan basılan Z ile aynı satır)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    expect((await kagit()).z!).not.toHaveProperty('exchanges');
    const satis = (id: string, no: number) => ({ id, no, dayId: GUN, type: 'tezgah' as const, status: 'kapali' as const, openedAt: Date.now(), updatedAt: Date.now() });
    db.insert(schema.orders).values([satis('DEG-ESKI', 9001), satis('DEG-YENI', 9002)] as (typeof schema.orders.$inferInsert)[]).run();
    db.insert(schema.exchanges).values({ id: 'DEG-1', no: 1, orderId: 'DEG-ESKI', saleId: 'DEG-YENI', carried: 0, difference: 0, dayId: GUN, createdAt: Date.now(), userId: 'x', requestId: 'deg-1', receipt: { istek: [] } } as unknown as typeof schema.exchanges.$inferInsert).run();
    expect((await kagit()).z!.exchanges).toBe(1);
    db.delete(schema.orders).where(eq(schema.orders.dayId, GUN)).run();
    expect((await kagit()).z!).not.toHaveProperty('exchanges');
  });

  it('kasa ekranı işareti Z fişine geçirir: eğitim gününün Z’si damgalı, banka kâğıdı damgasız', async () => {
    const basilan: string[] = [];
    vi.stubGlobal('window', { location: { hostname: 'localhost' } });
    vi.doMock('../src/lib/print', async (importOriginal) => ({
      ...(await importOriginal<Record<string, unknown>>()),
      printEach: async (parts: ReactNode[]) => {
        basilan.push(...parts.map((p) => (isValidElement(p) ? renderToStaticMarkup(p) : '')));
      },
    }));
    const AFTER_PAYMENT = '../src/lib/after-payment';
    const { printBankEodSlip } = (await import(/* @vite-ignore */ AFTER_PAYMENT)) as { printBankEodSlip: (boot: BootstrapDTO, slip: Slip) => Promise<void> };
    const boot = await h.ok<BootstrapDTO>('mudur', 'GET', '/bootstrap');
    const damga = (html: string) => html.split(DAMGA).length - 1;
    try {
      await printBankEodSlip(boot, await kagit());
      expect(basilan.map(damga)).toEqual([2, 0]);
      basilan.length = 0;
      await gunIsareti(false);
      await printBankEodSlip(boot, await kagit());
      expect(basilan.map(damga)).toEqual([0, 0]);
      // Günün değişim sayısı (yalnız değişimi olan günde gelir) kâğıda geçer
      expect(basilan.join('')).not.toContain('Exchanges');
      const slip = await kagit();
      basilan.length = 0;
      await printBankEodSlip(boot, { ...slip, z: { ...slip.z!, exchanges: 2 } });
      expect(basilan.map((x) => x.includes('Exchanges'))).toEqual([true, false]);
    } finally {
      vi.doUnmock('../src/lib/print');
      vi.unstubAllGlobals();
    }
  });
});
