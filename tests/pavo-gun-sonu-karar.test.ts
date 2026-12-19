import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tr } from '@shared/dil';
import type { BootstrapDTO } from '@shared/types';
import { emptyCount } from '../src/lib/cashCount';
import { pavoTiming } from '../server/okc/providers/pavo';
import { type FakePavo, startFakePavo } from './fake-pavo';
import { type Harness, startApp } from './harness';

/**
 * Genel denetim (1 Aralık 2026): kapanış ekranı yalnız `provider === 'pavo'`ya bakıp kart slibi satırını gizliyor ve
 * "Banka gün sonunu Pavo alacak" yazıyordu; sunucu otomatik gün sonunu birkaç durumda göndermiyor (ayar kapalı, kurulum
 * modu, cihaz eşleşmemiş, önceki gün sonu belirsiz, aynı gün yeniden açılıp kapanma). Açılış verisi sunucunun kararını
 * taşır (`integrations.okc.autoEod`, yalnız ekleme); ekran gizlemeyi ve "Pavo alacak"ı yalnız `true` iken yapar.
 */
let h: Harness;
let device: FakePavo;
const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

beforeAll(async () => {
  pavoTiming.askEveryMs = 0;
  pavoTiming.failConfirmMs = 0;
  device = await startFakePavo();
  h = await startApp({ PAVO_URL: device.url, PAVO_SERIAL: device.serial, PAVO_FINGERPRINT: 'AsilPOS-test' });
  await h.ok('patron', 'PUT', '/okc/settings', { provider: 'pavo' });
  await h.ok('patron', 'POST', '/okc/pair');
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false });
}, 60_000);
afterAll(async () => {
  await device.close();
  h.cleanup();
});

const okc = async () => (await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap')).integrations.okc;
const settings = async () => (await import('../server/lib/settings')).updateSettings;

describe('açılış verisi: gün kapanınca Pavo gün sonunu alacak mı', () => {
  it('gün kapalıyken karar yok (alan hiç gelmez)', async () => {
    const o = await okc();
    expect(o.provider).toBe('pavo');
    expect('autoEod' in o).toBe(false);
    expect('autoEodReason' in o).toBe(false);
  });

  it('gün açık, her şey yolunda: autoEod true, neden yok', async () => {
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await okc();
    expect(o.autoEod).toBe(true);
    expect('autoEodReason' in o).toBe(false);
  });

  it('ayar kapalıyken false ve neden; açılınca true', async () => {
    const update = await settings();
    update({ okcPavoAutoEod: false });
    try {
      const o = await okc();
      expect(o.autoEod).toBe(false);
      expect(o.autoEodReason).toMatch(/gün sonu alma kapalı/);
    } finally {
      update({ okcPavoAutoEod: true });
    }
    expect((await okc()).autoEod).toBe(true);
  });

  it('kurulum (eğitim) modunda false', async () => {
    const update = await settings();
    update({ demoMode: true });
    try {
      const o = await okc();
      expect(o.autoEod).toBe(false);
      expect(o.autoEodReason).toMatch(/Kurulum \(eğitim\) modunda/);
    } finally {
      update({ demoMode: false });
    }
  });

  it('cihaz eşleşmemişse false', async () => {
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    const seq = getSyncState<number>('pavo.sequence');
    setSyncState('pavo.sequence', 0);
    try {
      const o = await okc();
      expect(o.autoEod).toBe(false);
      expect(o.autoEodReason).toMatch(/eşleştirilmemiş/);
    } finally {
      setSyncState('pavo.sequence', seq ?? 1);
    }
    expect((await okc()).autoEod).toBe(true);
  });

  it('önceki gün sonunun sonucu belirsizse false', async () => {
    const { getSyncState, setSyncState } = await import('../server/lib/settings');
    const last = getSyncState('pavo.eod.last');
    setSyncState('pavo.eod.last', { status: 'unknown', trigger: 'otomatik', dayId: null, batchNo: null, message: 'x', acquirers: [] });
    try {
      const o = await okc();
      expect(o.autoEod).toBe(false);
      expect(o.autoEodReason).toMatch(/belirsiz/);
    } finally {
      const { db, schema } = await import('../server/db/client');
      const { eq } = await import('drizzle-orm');
      if (last) setSyncState('pavo.eod.last', last);
      else db.delete(schema.syncState).where(eq(schema.syncState.key, 'pavo.eod.last')).run();
    }
  });

  it('Pavo dışı bağlantıda alan yok (Beko ve kapalı kurulumlar değişmez)', async () => {
    const update = await settings();
    update({ okcProvider: 'tokenkablo' });
    try {
      const o = await okc();
      expect(o.provider).toBe('tokenkablo');
      expect('autoEod' in o).toBe(false);
    } finally {
      update({ okcProvider: 'pavo' });
    }
  });
});

describe('kapanış ekranı: karar neye bağlı', () => {
  const render = async (okcPatch: Record<string, unknown>, props: Record<string, unknown> = {}) => {
    const { SlipCounts } = (await load('src/pages/cash/CashCount.tsx')) as { SlipCounts: FC<Record<string, unknown>> };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const qc = new QueryClient();
    qc.setQueryData(['bootstrap'], { ...h.boot, integrations: { ...h.boot.integrations, okc: { ...h.boot.integrations.okc, ...okcPatch } } });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(SlipCounts, { summary: null, value: emptyCount(), onChange: () => {}, ...props })));
  };
  const card = () => h.boot.paymentMethods.find((m) => m.zField === 'card')!;

  it('autoEod true: bugünkü gibi (kart satırı yok, "Pavo kendisi alır")', async () => {
    const { PAVO_CARD_TEXT, PAVO_MANUAL_TEXT } = await load('src/pages/cash/CashCount.tsx');
    const html = await render({ provider: 'pavo', autoEod: true }, { autoEod: true });
    expect(html).toContain(PAVO_CARD_TEXT);
    expect(html).not.toContain(PAVO_MANUAL_TEXT);
    expect(html).not.toContain(`${card().name} slip tutarı`);
  });

  it('autoEod false: kart satırı görünür, elle alın metni ve neden; "kendisi alır" yok', async () => {
    const { PAVO_CARD_TEXT, PAVO_MANUAL_TEXT } = await load('src/pages/cash/CashCount.tsx');
    const html = await render({ provider: 'pavo', autoEod: false, autoEodReason: 'Cihaz eşleştirilmemiş' }, { autoEod: false });
    expect(html).toContain(`${card().name} slip tutarı`);
    expect(html).toContain(PAVO_MANUAL_TEXT);
    expect(html).toContain('Cihaz eşleştirilmemiş');
    expect(html).not.toContain(PAVO_CARD_TEXT);
    expect(html).not.toContain('Beko');
    expect(PAVO_MANUAL_TEXT).toBe('Pavo gün sonunu bu gün kendiliğinden almayacak; cihazdan elle alın ve slibi yazın');
  });

  it('karar yok (eski sunucu, autoEod null): kart satırı görünür, "almayacak" iddiası ve "kendisi alır" yok', async () => {
    const { PAVO_CARD_TEXT, PAVO_MANUAL_TEXT } = await load('src/pages/cash/CashCount.tsx');
    const html = await render({ provider: 'pavo' }, { autoEod: null });
    expect(html).toContain(`${card().name} slip tutarı`);
    expect(html).not.toContain(PAVO_CARD_TEXT);
    expect(html).not.toContain(PAVO_MANUAL_TEXT);
  });

  it('geçmiş günün föyü (autoEod verilmez): bugünün kararı uygulanmaz, eski davranış; elle alın denmez', async () => {
    const { PAVO_CARD_TEXT, PAVO_MANUAL_TEXT } = await load('src/pages/cash/CashCount.tsx');
    for (const patch of [{ provider: 'pavo' }, { provider: 'pavo', autoEod: false, autoEodReason: 'Cihaz eşleştirilmemiş' }]) {
      const html = await render(patch);
      expect(html).toContain(PAVO_CARD_TEXT);
      expect(html).not.toContain(PAVO_MANUAL_TEXT);
      expect(html).not.toContain(`${card().name} slip tutarı`);
    }
  });

  it('Beko (Token) metinleri aynı: autoEod olsa da olmasa da', async () => {
    const { BEKO_SLIP_TEXT } = await load('src/pages/cash/CashCount.tsx');
    for (const patch of [{ provider: 'tokenkablo' }, { provider: 'tokenx', autoEod: true }, { provider: 'tokenkablo', autoEod: false }]) {
      const html = await render(patch);
      expect(html).toContain(BEKO_SLIP_TEXT);
      expect(html).toContain(`${card().name} slip tutarı`);
    }
  });

  it('Günü kapat adımı: "Pavo alacak" yalnız autoEod true iken; değilse elle alma metni', () => {
    const flow = read('src/pages/cash/DayCloseFlow.tsx');
    expect(flow).toMatch(/device === 'pavo' && boot\.integrations\.okc\.autoEod === true && <p[^>]*>\{t\('gunSonu\.pavoAlacak'\)\}<\/p>/);
    expect(tr['gunSonu.pavoAlacak']).toBe('Banka gün sonunu Pavo alacak');
    expect(flow).toMatch(/device === 'pavo' && boot\.integrations\.okc\.autoEod === false/);
    expect(flow).toContain('autoEod={boot.integrations.okc.autoEod ?? null}');
    // Elle alma metni CashCount'un PAVO_MANUAL_TEXT'iyle aynı anahtardan (KS12: sözlük)
    expect(flow).toContain("t('sayim.pavo.elle')");
    expect(read('src/pages/cash/CashCount.tsx')).toContain("PAVO_MANUAL_TEXT = tr['sayim.pavo.elle']");
    // Cihaz gün sonu olayı açılış verisini yeniler (karar bayat kalmaz)
    expect(read('src/lib/live.ts')).toMatch(/okc\.eod'\) qc\.invalidateQueries\(\{ queryKey: \['bootstrap'\] \}\)/);
  });
});
