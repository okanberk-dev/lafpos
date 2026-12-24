import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { STOK_BELGE_SEVIYESI, type StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import { type Harness, PINS, startApp } from './harness';

/**
 * Denemenin devri uykuda (AGENTS.md kural 6, istek bütçesi): bu sürüm stok belgelerinde seviye 3 konuşur. Panel seviye 4'ü
 * bilse de kasa arşivi sormaz ve `gecis` göndermez; kutuda böyle bir mesaj, ayrıntısı eksik bir sayım olsa da istekler
 * bunlar yokken olduğu gibidir. Seviye 4'ün davranışı: tests/stok-devir.test.ts
 */
const PANEL = 'https://ladmin.example.test';
const PERAKENDE_KE = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'mobilpara', 'stok'],
} as const;

const istekler: string[] = [];
let panelV = 4;
const gercekFetch = globalThis.fetch;
async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  istekler.push(`${init?.method ?? 'GET'} ${url.pathname} ${url.searchParams.get('v') ?? ''}`);
  const simdi = new Date().toISOString();
  if (url.pathname.endsWith('/baglanti')) return Response.json({ ok: true, surum: '', baglanti: {}, stok: { isaret: '1', v: panelV } });
  if (url.pathname.endsWith('/stok/belgeler')) return Response.json({ v: Number(url.searchParams.get('v') ?? 1), sube: 'marina', simdi, isaret: '1', depolar: [], belgeler: [], acik: [] });
  return Response.json({ ok: true, simdi, tekrar: false });
}

let h: Harness;
let c: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let bd: typeof import('../server/sync/baglanti-dagitim');
let ayar: typeof import('../server/lib/settings');

beforeAll(async () => {
  h = await startApp();
  c = await import('../server/db/client');
  sb = await import('../server/sync/stok-belgesi');
  bd = await import('../server/sync/baglanti-dagitim');
  ayar = await import('../server/lib/settings');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL, lafmaliyetToken: 'l'.repeat(40) });
  globalThis.fetch = sahtePanel as typeof fetch;
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(PERAKENDE_KE)).toBe('uygulandi');
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}, 60_000);
afterAll(() => {
  globalThis.fetch = gercekFetch;
  vi.restoreAllMocks();
  h?.cleanup();
});

/** Bir günün olağan adımları: bağlantı sorusu, kuyruk, "Panelden belgeleri al", yeniden soru. Dönen: atılan istekler */
async function adimlar(): Promise<string[]> {
  ayar.setSyncState('stok.belgeler', {});
  istekler.length = 0;
  for (let i = 0; i < 2; i++) {
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    await sb.stokBelgeKuyrugunuGonder();
    await h.ok('patron', 'POST', '/stock/belgeler/al').catch(() => null);
    ayar.setSyncState('stok.belgeler', { ...ayar.getSyncState<object>('stok.belgeler'), sonElle: 0 });
  }
  return [...istekler];
}

describe('seviye 3', () => {
  it('kasanın konuştuğu seviye 3', () => expect(STOK_BELGE_SEVIYESI).toBe(3));

  it.each([3, 4])('panel seviye %i: bekleyen mesaj ve ayrıntısız sayım hiçbir istek doğurmaz', async (v) => {
    panelV = v;
    c.db.delete(c.schema.outbox).run();
    c.db.delete(c.schema.stockDocsApplied).run();
    const olagan = await adimlar();
    expect(olagan.filter((i) => i.startsWith('GET /api/panel/pos/stok/belgeler 3')).length).toBeGreaterThan(0);

    c.db.insert(c.schema.stockDocsApplied).values({ panelDocId: 11, kind: 'sayim', isaret: 1, appliedAt: 1, reportedAt: 1 }).run();
    const { gecisiKuyrugaYaz } = await import('../server/services/stok-devir');
    c.tx((t) => gecisiKuyrugaYaz(t, { sube: 'marina', kasa: sb.stokKasaKimligi(), fark: 0 }, { neden: 'deneme_bitti', belgeler: [11], duzeltmeler: [] }, Date.now() - 1000));
    const mesaj = c.db.select().from(c.schema.outbox).all();
    expect(mesaj).toHaveLength(1);
    expect(await adimlar()).toEqual(olagan);
    expect(c.db.select().from(c.schema.outbox).all()).toEqual(mesaj);
    expect(c.db.select().from(c.schema.stockDocsApplied).where(eq(c.schema.stockDocsApplied.panelDocId, 11)).get()!.detail).toBeNull();
    expect(ayar.getSyncState('stok.arsiv')).toBeNull();
    expect((await h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler')).devir).toMatchObject({ bekleyen: 1, reddedildi: false });
  });
});
