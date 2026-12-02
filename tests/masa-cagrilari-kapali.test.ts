import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { SiteAlertsDTO } from '@shared/site-alerts';
import type { FloorStateDTO } from '@shared/types';
import { type FakeSite, panelCall, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';

/**
 * Şubenin "Garson çağır" özelliği Asil yönetim panelinde kapalıyken (bağlantı yanıtının `ozellikler.garson` alanı) masa
 * çağrıları kasada görünmez: olay (zil, uyarı), uyarı listesi (şerit), masa rozeti ve Uzaktan'ın okuduğu listeler boş.
 * Alan yokken, bozukken ve `true` iken davranış bugünkü gibi (tests/table-calls.test.ts). Değer gün kapanışını beklemez;
 * istek başarısızken son değer kalır. docs/03-ENTEGRASYON.md §4b "Özellikler", §2.3 "Masa çağrıları".
 */
const SECRET = 'c'.repeat(48);
let h: Harness;
let site: FakeSite;

beforeAll(async () => {
  site = await startFakeSite(SECRET);
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SECRET });
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: 'https://ladmin.laffogato.net', lafmaliyetToken: 'l'.repeat(40) });
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
});
afterAll(async () => {
  h.cleanup();
  await site.close();
});

const alerts = () => h.ok<SiteAlertsDTO>('garson', 'GET', '/sync/alerts');
const floor = () => h.ok<FloorStateDTO>('garson', 'GET', '/floor');
const answer = (extra: Record<string, unknown> = {}) => ({ ok: true, surum: 'abcdef0123456789', ...extra });
const reply = (status: number, json: unknown) => (async () => ({ status, json })) as never;

async function pull(status: number, json: unknown) {
  const { pullConnections } = await import('../server/sync/baglanti-dagitim');
  return pullConnections({ fetchImpl: reply(status, json) });
}
async function kapali() {
  const { masaCagrilariKapali } = await import('../server/sync/panel-ozellikler');
  return masaCagrilariKapali();
}
async function sync() {
  const { bus } = await import('../server/lib/events');
  const { syncOnlineOrders } = await import('../server/sync/laffogato-orders');
  const events: LiveEvent[] = [];
  const listen = (e: LiveEvent) => events.push(e);
  bus.on('event', listen);
  try {
    await syncOnlineOrders();
  } finally {
    bus.off('event', listen);
  }
  return events;
}
const rang = (events: LiveEvent[]) => events.filter((e) => e.kind === 'site.call.new').map((e) => e.message);
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

describe('yanıt ayrışması (saf)', () => {
  it('true, false, yok ve bozuk', async () => {
    const { ozellikleriOku } = await import('../server/sync/panel-ozellikler');
    expect(ozellikleriOku(answer({ ozellikler: { garson: true } }))).toEqual({ garson: true });
    expect(ozellikleriOku(answer({ ozellikler: { garson: false } }))).toEqual({ garson: false });
    // Alan yok (eski panel) ya da bozuk: bilinmiyor
    expect(ozellikleriOku(answer())).toEqual({ garson: null });
    expect(ozellikleriOku(answer({ ozellikler: {} }))).toEqual({ garson: null });
    for (const bozuk of [null, 'kapali', 0, [], { garson: 'false' }, { garson: 0 }, { garson: null }, { garson: {} }]) {
      expect(ozellikleriOku(answer({ ozellikler: bozuk }))).toEqual({ garson: null });
    }
    // Geçerli yanıt değil: eldeki değere dokunulmaz
    expect(ozellikleriOku({ ok: false, ozellikler: { garson: false } })).toBeNull();
    expect(ozellikleriOku({ ozellikler: { garson: false } })).toBeNull();
    expect(ozellikleriOku(null)).toBeNull();
    expect(ozellikleriOku('metin')).toBeNull();
  });
});

describe('bağlantı sorusundan saklama', () => {
  it('false hemen geçerli (gün açıkken de); başarısız istek ve geçersiz yanıt son değeri korur; alan yoksa bilinmiyor', async () => {
    const { getOpenDay } = await import('../server/services/orders');
    const { db } = await import('../server/db/client');
    expect(getOpenDay(db)).toBeTruthy();
    expect(await kapali()).toBe(false);
    await pull(200, answer({ ozellikler: { garson: false } }));
    expect(await kapali()).toBe(true);
    // Bağlantı değerleri gibi bekletilmez: bekleyen kayıt yok, ayarlar dosyası gerekmez
    const { bekleyenBaglanti } = await import('../server/sync/baglanti-dagitim');
    expect(bekleyenBaglanti()).toBeNull();

    // İstek başarısız (panel hatası, geçersiz yanıt): son değer kalır
    await pull(503, answer({ ozellikler: { garson: true } }));
    expect(await kapali()).toBe(true);
    await pull(200, { ok: false, ozellikler: { garson: true } });
    expect(await kapali()).toBe(true);
    const { pullConnections } = await import('../server/sync/baglanti-dagitim');
    await expect(
      pullConnections({
        fetchImpl: (async () => {
          throw new Error('ağ yok');
        }) as never,
      }),
    ).rejects.toThrow();
    expect(await kapali()).toBe(true);

    // Başarılı yanıtta alan yok ya da bozuk: bilinmiyor (açık gibi)
    await pull(200, answer());
    expect(await kapali()).toBe(false);
    await pull(200, answer({ ozellikler: { garson: false } }));
    expect(await kapali()).toBe(true);
    await pull(200, answer({ ozellikler: { garson: 'false' } }));
    expect(await kapali()).toBe(false);
    await pull(200, answer({ ozellikler: { garson: true } }));
    expect(await kapali()).toBe(false);
  });
});

describe('kapalıyken çağrı kasada görünmez', () => {
  const su = panelCall({ id: 'tcl-aaaaaaaaaaaaaaaa', label: 'Masa S4', reason: 'water', createdAt: ago(3) });
  const garson = panelCall({ id: 'tcl-bbbbbbbbbbbbbbbb', label: 'Masa B9', reason: 'waiter', createdAt: ago(2) });
  const yeni = panelCall({ id: 'tcl-cccccccccccccccc', label: 'Masa S4', reason: 'napkin', createdAt: ago(1) });

  it('bilinmiyorken bugünkü gibi: çalar, şeritte ve masa kartında görünür', async () => {
    await pull(200, answer());
    expect(await kapali()).toBe(false);
    site.tableCalls = [su];
    expect(rang(await sync())).toEqual(['S4 · Su istiyor']);
    expect((await alerts()).calls?.map((c) => c.id)).toEqual([su.id]);
    expect((await floor()).siteCalls?.map((c) => c.id)).toEqual([su.id]);
  });

  it('kapanınca: açık ekranlar yenilensin diye bir olay, liste ve rozet boş; yeni çağrı çalmaz', async () => {
    const { bus } = await import('../server/lib/events');
    const events: LiveEvent[] = [];
    const listen = (e: LiveEvent) => events.push(e);
    bus.on('event', listen);
    try {
      await pull(200, answer({ ozellikler: { garson: false } }));
    } finally {
      bus.off('event', listen);
    }
    expect(events.filter((e) => e.kind === 'site.call.done').map((e) => [e.topic, e.tableId ?? null])).toEqual([['tables', null]]);
    // Aynı değer yeniden gelince olay yok
    const again: LiveEvent[] = [];
    const l2 = (e: LiveEvent) => again.push(e);
    bus.on('event', l2);
    try {
      await pull(200, answer({ ozellikler: { garson: false } }));
    } finally {
      bus.off('event', l2);
    }
    expect(again).toEqual([]);

    expect((await alerts()).calls).toEqual([]);
    expect((await floor()).siteCalls).toEqual([]);
    // Yeni çağrılar: olay yok (zil yok), liste yine boş
    site.tableCalls = [su, garson, yeni];
    const ev = await sync();
    expect(ev.some((e) => e.kind === 'site.call.new')).toBe(false);
    expect((await alerts()).calls).toEqual([]);
    expect((await floor()).siteCalls).toEqual([]);
    // Listeden düşen çağrı da olay yaymaz
    site.tableCalls = [yeni];
    expect((await sync()).some((e) => e.kind === 'site.call.new' || e.kind === 'site.call.done')).toBe(false);
    // Site bağlantısı olan kasada `configured` bozulmaz
    expect((await alerts()).configured).toBe(true);
  });

  it('"Gördüm" ucu bozulmaz: saklanan çağrı sitede yanıtlanır', async () => {
    const r = await h.call('garson', 'POST', `/sync/calls/${yeni.id}/ack`);
    expect(r.status).toBe(200);
    expect(site.callAcks.at(-1)).toMatchObject({ id: yeni.id });
    site.tableCalls = [];
    await sync();
  });

  it('yeniden açılınca: hâlâ açık çağrı şeritte görünür (zil listeden çalar), yeni çağrı olayı yok; sonra gelen çağrı olay yayar', async () => {
    site.tableCalls = [su, garson];
    await pull(200, answer({ ozellikler: { garson: false } }));
    expect(rang(await sync())).toEqual([]);
    await pull(200, answer({ ozellikler: { garson: true } }));
    expect(await kapali()).toBe(false);
    const ev = await sync();
    expect(rang(ev)).toEqual([]);
    expect((await alerts()).calls?.map((c) => c.id)).toEqual([su.id, garson.id]);
    expect((await floor()).siteCalls?.map((c) => c.id)).toEqual([su.id, garson.id]);
    const yeni2 = panelCall({ id: 'tcl-dddddddddddddddd', label: 'Masa S4', reason: 'napkin', createdAt: ago(0.5) });
    site.tableCalls = [su, garson, yeni2];
    expect(rang(await sync())).toEqual(['S4 · Peçete istiyor']);
  });

  it('Uzaktan özeti (buildSnapshot) kapalıyken çağrı taşımaz, açılınca taşır', async () => {
    const { buildSnapshot } = await import('../server/sync/cloud');
    site.tableCalls = [su];
    await pull(200, answer({ ozellikler: { garson: true } }));
    await sync();
    expect(buildSnapshot().floor.siteCalls?.map((c) => c.id)).toEqual([su.id]);
    await pull(200, answer({ ozellikler: { garson: false } }));
    expect(buildSnapshot().floor.siteCalls).toEqual([]);
    await pull(200, answer({ ozellikler: { garson: true } }));
    expect(buildSnapshot().floor.siteCalls?.map((c) => c.id)).toEqual([su.id]);
  });

  it('panel bağlantısı kaldırılırsa saklanan false yok sayılır: çağrılar görünür', async () => {
    const { env } = await import('../server/env');
    await pull(200, answer({ ozellikler: { garson: false } }));
    expect(await kapali()).toBe(true);
    expect((await alerts()).calls).toEqual([]);
    const url = env.lafmaliyetUrl;
    Object.assign(env, { lafmaliyetUrl: '' });
    try {
      expect(await kapali()).toBe(false);
      expect((await alerts()).calls?.map((c) => c.id)).toEqual([su.id]);
    } finally {
      Object.assign(env, { lafmaliyetUrl: url });
    }
    expect(await kapali()).toBe(true);
    await pull(200, answer({ ozellikler: { garson: true } }));
  });
});
