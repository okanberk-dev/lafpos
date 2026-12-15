import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { paraAyarla } from '@shared/money';
import { etkinVergiOranlari, vergiAyarla } from '@shared/vergi';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Panel menüsünde oranı yüzünden atlanan kalem, şube profilinin oranları değişince kasaya iner (KP-6a; shared/vergi.ts,
 * server/sync/panel-menu.ts `vergiUyar`). Uygulanan işaret o listeyi hangi oranlarla değerlendirdiğini kaydeder; oranlar
 * değişince sıradaki olağan çekim (gün açılışı, yeniden başlama) koşulsuz gider ve liste yeniden değerlendirilir. Yeni
 * istek doğmaz. Türkiye kasasının kaydı ve koşullu isteği aynı (tests/panel-menu.test.ts).
 */
const SITE_ANAHTARI = 's'.repeat(48);
const PANEL_ANAHTARI = 'm'.repeat(44);

const KE_KODLARI = [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true as const }];
const keProfili = (kodlar: unknown[]) => ({ v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar }, ozellikler: ['barkod'] });

let h: Harness;
let site: FakeSite;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let pp: typeof import('../server/sync/panel-profil');
let baglanti: typeof import('../server/sync/baglanti-dagitim');

let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const yedek = async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261209-0900.db';
const urunler = () => client.db.select().from(client.schema.products).all();
const panelUrunu = (extId: string) => urunler().find((p) => p.extSource === 'panel' && p.extId === extId);
const durum = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown>;

beforeAll(async () => {
  site = await startFakeSite(SITE_ANAHTARI);
  panel = sahteMenuPaneli({ anahtar: PANEL_ANAHTARI, kaynak: 'karma', hiz: 100_000 });
  panel.categories = [{ key: 'pc-14', name: 'Textiles', sort: 40 }];
  panel.items = [kalem('501', 'Sabuni', 25000, { kdv: 8 }), kalem('502', 'Kikoy', 526000, { kdv: 16 })];
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SITE_ANAHTARI });
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: PANEL_ANAHTARI });
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, okcProvider: 'kapali' });
  pm = await import('../server/sync/panel-menu');
  pp = await import('../server/sync/panel-profil');
  baglanti = await import('../server/sync/baglanti-dagitim');
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
  await site?.close();
});

describe('Kenya kasası: profilin oranları değişince atlanan kalem iner', () => {
  it('KE (B %16, C %0): %16 kalem açılır, %8 kalem nedeniyle atlanır; işaret uygulanır, oran izi kaydedilir', async () => {
    expect(pp.profilHaber(keProfili(KE_KODLARI))).toBe('uygulandi');
    await baglanti.pullConnections();
    await pm.panelMenuTuru({ now: saat(), backup: yedek });
    expect(pm.panelMenuKipi()).toBe('karma');
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi', status: 200 });
    expect(panelUrunu('502')).toMatchObject({ name: 'Kikoy', kdvRate: 16 });
    expect(panelUrunu('501')).toBeUndefined();
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), vergi: 'B=16,C=0,A=0m' });
    expect(durum().uyari).toMatch(/^1 kalem eksik ya da bozuk geldi, atlandı \(Sabuni: KDV oranı geçersiz \(8\)\)/);
  });

  it('oranlar değişmeden yeniden başlayan kasa koşullu sorar (304)', async () => {
    pm.resetPanelMenu();
    expect(pm.panelMenuGerekli(saat())).toBe('yeniden-baslama');
    expect(await pm.panelMenuEsitle({ now: saatMs })).toMatchObject({ durum: 'degismedi', status: 304 });
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: `"${panel.isaret()}"`, status: 304 });
  });

  it('gün açıkken gelen E %8 bekler; gün kapanınca uygulanır; gün yeniden açılınca çekim koşulsuz gider, %8 kalem açılır, uyarı silinir', async () => {
    const yeni = keProfili([...KE_KODLARI, { kod: 'E', oran: 8 }]);
    expect(pp.profilHaber(yeni)).toBe('bekliyor');
    expect(etkinVergiOranlari('panelMenu')).toEqual([16, 0]);
    const { getOpenDay } = await import('../server/services/orders');
    const gun = getOpenDay(client.db)!;
    await h.ok('kasa', 'POST', '/cash/day/close', { countedCash: null });
    expect(pp.applyPendingProfil()).toBe(true);
    expect(etkinVergiOranlari('panelMenu')).toEqual([16, 0, 8]);
    // Gün kapalı: menü ucuna istek yok (oranlar değişti diye yeni istek doğmaz)
    const once = panel.menuIstekleri().length;
    expect(pm.panelMenuGerekli(saat())).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(once);

    await h.ok('mudur', 'POST', `/cash/days/${gun.id}/reopen`, { reason: 'Vergi kodu eklendi' });
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi', status: 200 });
    expect(panel.menuIstekleri()).toHaveLength(once + 1);
    // İşaret aynı ama oranlar değişti: koşulsuz; kasanın raporu sorguda yine son uyguladığı işaret
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: null, status: 200, sorgu: { uygulanan: panel.isaret() } });
    expect(panelUrunu('501')).toMatchObject({ name: 'Sabuni', kdvRate: 8 });
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), vergi: 'B=16,C=0,A=0m,E=8', uyari: null });
  });

  it('%16\'yı bilmeyen derlemenin kaydı (oran izi yok): bu sürüme geçen Kenya kasasının ilk çekimi koşulsuz', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    const { vergi: _, ...eski } = durum();
    setSyncState('panel.menu', eski);
    pm.resetPanelMenu();
    expect(pm.panelMenuGerekli(saat())).toBe('yeniden-baslama');
    expect(await pm.panelMenuEsitle({ now: saatMs })).toMatchObject({ status: 200 });
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: null, status: 200 });
    expect(durum()).toMatchObject({ vergi: 'B=16,C=0,A=0m,E=8' });
    // Sonraki yeniden başlama yine koşullu
    pm.resetPanelMenu();
    expect(await pm.panelMenuEsitle({ now: saat() })).toMatchObject({ durum: 'degismedi', status: 304 });
  });
});
