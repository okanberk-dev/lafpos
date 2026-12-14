import { createHmac } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import { imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type UyeRolu, uyeYapabilir } from '@shared/kontrol';
import type { GecisRaporu } from '@shared/panel-menu';
import { type FakeSite, siteMenuFixture, startFakeSite } from './fake-site';
import { type Harness, PINS, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteKalem, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * GEÇ-OTO (docs/03-ENTEGRASYON.md §4f "Kendiliğinden rapor ve geçiş"): geçiş döneminde (`karma`) rapor kendiliğinden
 * çıkar ve panele gider (işaret değişince ve günde en az bir kez; aynı rapor 20 saat içinde yeniden gitmez: panel 24 saatte eski sayar); panel `panel`
 * isteyince kasa gün KAPALIYKEN ve engel yokken aynı `paneleGec` ile kendisi geçer (adlı yedek, denetim kaydında
 * "Otomatik"); gün açıkken menüye hiçbir şey yazılmaz; kip `site` iken hiçbir istek gitmez; elle siteye dönüşten sonra
 * kendiliğinden yeniden geçmez; AsilPOS Uzaktan'ın `menu.panel` komutu. Sabit veri: kurulum verisindeki site menüsü,
 * sahte panelin listesi onun aynısı (site kimliğiyle), sahte site imzalı menüyle
 */
const ANAHTAR = 'm'.repeat(44);
const SITE_ANAHTARI = 's'.repeat(48);
const BULUT = 'https://merkez-oto.test';
const BULUT_ANAHTARI = 'k'.repeat(40);
const DK = 60_000;
const SA = 60 * DK;

let h: Harness;
let panel: SahteMenuPaneli;
let site: FakeSite;
let siteSatista: Map<string, boolean>;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let jobs: typeof import('../server/jobs');
let settings: typeof import('../server/lib/settings');

let temizKalemler: SahteKalem[] = [];
let temizKategoriler: unknown[] = [];
let baslangic: ReturnType<typeof urunler> = [];

const urunler = () => client.db.select().from(client.schema.products).all();
const kayit = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, any> | undefined;
const denetim = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === action);
const acikGun = () => client.db.select().from(client.schema.businessDays).where(isNull(client.schema.businessDays.closedAt)).get();
const raporIstekleri = () => panel.istekler.filter((i) => i.path === '/api/panel/pos/menu/rapor');
const yedekler = async (ad: string) => {
  const { env } = await import('../server/env');
  const dir = join(env.dataDir, 'backups');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.includes(ad)) : [];
};
const urunDokumu = () => JSON.stringify([urunler(), client.db.select().from(client.schema.categories).all()]);

function gunAc() {
  if (acikGun()) return;
  client.db.update(client.schema.businessDays).set({ closedAt: null }).where(eq(client.schema.businessDays.id, 'gun-oto')).run();
}
function gunKapat() {
  client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).where(isNull(client.schema.businessDays.closedAt)).run();
}

/** Kasa geçiş döneminde (`karma`); panelin istediği kip bağlantı sorusuyla öğrenilir */
async function karmaKasa(kaynak: 'karma' | 'panel' = 'panel') {
  settings.setSyncState('panel.menu', { kip: 'karma', kipAt: Date.now(), alan: true });
  panel.kaynak = kaynak;
  await baglanti.pullConnections();
}

beforeAll(async () => {
  panel = sahteMenuPaneli({ anahtar: ANAHTAR, hiz: 100_000 });
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp();
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR, merkezUrl: BULUT, cloudSecret: BULUT_ANAHTARI });
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
  jobs = await import('../server/jobs');
  settings = await import('../server/lib/settings');
  const { db, schema } = client;
  const siteUrunleri = db.select().from(schema.products).where(eq(schema.products.extSource, 'laffogato')).all();
  // Denemelerin açıp kapattığı boş iş günü
  db.insert(schema.businessDays).values({ id: 'gun-oto', date: '2026-12-01', zNo: 1, openedAt: Date.now(), closedAt: Date.now() }).run();
  const kategoriler = db.select().from(schema.categories).where(eq(schema.categories.extSource, 'laffogato')).all();
  temizKategoriler = kategoriler.map((c) => ({ key: `k-${c.extKey}`, name: c.name, sort: c.sort, siteKey: c.extKey }));
  const katAnahtari = new Map(kategoriler.map((c) => [c.id, `k-${c.extKey}`]));
  temizKalemler = siteUrunleri.map((p, i) => kalem(String(1000 + i), p.name, p.price, { priceMinorL: p.priceL ?? 0, kdv: p.kdvRate, siteMenuId: p.siteMenuId, category: katAnahtari.get(p.categoryId)!, rev: 3 }));
  site = await startFakeSite(SITE_ANAHTARI);
  siteSatista = new Map(site.panelActive);
  Object.assign(env, { laffogatoUrl: site.url, laffogatoPanelSecret: SITE_ANAHTARI });
  baslangic = urunler();
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  h?.cleanup();
  await site?.close();
});

beforeEach(() => {
  const { db, schema } = client;
  for (const p of baslangic) db.update(schema.products).set(p).where(eq(schema.products.id, p.id)).run();
  const ids = new Set(baslangic.map((p) => p.id));
  for (const p of urunler()) {
    if (ids.has(p.id)) continue;
    db.delete(schema.productOptionGroups).where(eq(schema.productOptionGroups.productId, p.id)).run();
    db.delete(schema.products).where(eq(schema.products.id, p.id)).run();
  }
  db.delete(schema.categories).where(eq(schema.categories.extSource, 'panel')).run();
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'panel.menu')).run();
  gunKapat();
  pm.resetPanelMenu();
  Object.assign(panel, { kaynak: 'site', menuAlani: true, menuUcu: true, zorla: null, ag: false, anahtar: ANAHTAR, sube: 'marina', raporUcu: true, raporDurumu: 200 });
  panel.items = temizKalemler.map((k) => ({ ...k }));
  panel.categories = temizKategoriler;
  panel.degistir(() => undefined);
  panel.istekler.length = 0;
  panel.raporlar.length = 0;
  panel.raporGovdeleri.length = 0;
  Object.assign(site, { menu: siteMenuFixture(), panelActive: new Map(siteSatista), panelOnMenu: new Map(), panelPrices: new Map(), panelMenuStatus: [], calls: [], menuRequests: [] });
  jobs.resetMenuScheduler();
});

describe('kendiliğinden rapor (karma)', () => {
  it('başarılı çekimden sonra rapor panele gider; işaret aynıyken yeniden çıkmaz, aynı rapor 20 saat içinde ikinci kez gitmez, sonra yeniden gider', async () => {
    const t0 = Date.now();
    gunAc();
    await karmaKasa('karma');
    // Kasa yeniden başladı: menü bir kez çekilir, ardından rapor (aynı liste kullanılır: menü ucuna ikinci istek yok)
    expect(await pm.panelMenuTuru({ now: t0 })).toMatchObject({ status: 200 });
    expect(panel.menuIstekleri()).toHaveLength(1);
    expect(panel.raporGovdeleri).toHaveLength(1);
    // Panel sözleşmesi aynı: gövdenin alanları bugünkülerle bire bir
    expect(Object.keys(panel.raporGovdeleri[0]!).sort()).toEqual(['at', 'engelleyen', 'genel', 'isaret', 'kaynak', 'kip', 'satirlar', 'sayilar', 'sube', 'version']);
    expect(panel.raporGovdeleri[0]).toMatchObject({ version: 1, sube: 'marina', isaret: panel.isaret(), kaynak: 'karma', kip: 'karma', engelleyen: 0 });
    expect(kayit()).toMatchObject({ rapor: { engelleyen: 0, panele: 'panel' }, oto: { raporAt: t0, isaret: panel.isaret(), hata: null } });
    // Hata kartın kırmızı alanına düşmez
    expect(kayit()!.lastError).toBeNull();

    // İşaret aynı: 20 dk sonra tur yeniden rapor çıkarmaz, istek de atmaz
    await pm.panelMenuTuru({ now: t0 + 20 * DK });
    expect(panel.menuIstekleri()).toHaveLength(1);
    expect(raporIstekleri()).toHaveLength(1);

    // Rapor yeniden çıkarılsa da (son rapor eskimiş sayılır) aynı öz 20 saat içinde panele yeniden gitmez
    settings.setSyncState('panel.menu', { ...kayit(), oto: { ...kayit()!.oto, raporAt: t0 - 25 * SA } });
    expect(await pm.otomatikTur({ now: t0 + 40 * DK })).toBe('rapor');
    expect(raporIstekleri()).toHaveLength(1);
    expect(kayit()).toMatchObject({ oto: { raporAt: t0 + 40 * DK }, rapor: { panele: 'panel' } });

    // Panelde menü değişti (işaret): çekim ve yeni rapor. 15 dakikalık aralık dolmadan tetik bekler
    panel.degistir((p) => (p.items = [...p.items, kalem('2001', 'Fıstıklı Latte', 19500, { category: temizKalemler[0]!.category })]));
    await baglanti.pullConnections();
    expect(await pm.panelMenuTuru({ now: t0 + 50 * DK })).toMatchObject({ durum: 'uygulandi' });
    expect(raporIstekleri()).toHaveLength(1);
    await pm.panelMenuTuru({ now: t0 + 56 * DK });
    expect(raporIstekleri()).toHaveLength(2);
    expect(panel.raporGovdeleri[1]).toMatchObject({ isaret: panel.isaret(), sayilar: { zatenPanel: 1 } });

    // 24 saat sonra aynı rapor yeniden gider (günde en az bir kez)
    await pm.panelMenuTuru({ now: t0 + 25 * SA });
    expect(raporIstekleri()).toHaveLength(3);
    expect(panel.raporGovdeleri[2]).toMatchObject({ isaret: panel.isaret() });
  });

  it('rapor panele gidemezse kırmızı hata birikmez; sonraki tetikte (15 dk sonra) yeniden denenir', async () => {
    const t0 = Date.now();
    gunAc();
    await karmaKasa('karma');
    panel.raporDurumu = 500;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await pm.panelMenuTuru({ now: t0 });
      expect(raporIstekleri()).toHaveLength(1);
      expect(kayit()).toMatchObject({ lastError: null, oto: { denemeAt: t0 } });
      expect(kayit()!.oto.hata).toMatch(/gönderilemedi/);
      expect((await h.ok<{ panelMenu: { lastError: string | null; kipHata: string | null } }>('patron', 'GET', '/sync/status')).panelMenu).toMatchObject({ lastError: null, kipHata: null });
      await pm.panelMenuTuru({ now: t0 + 10 * DK });
      expect(raporIstekleri()).toHaveLength(1);
      panel.raporDurumu = 200;
      await pm.panelMenuTuru({ now: t0 + 16 * DK });
      expect(raporIstekleri()).toHaveLength(2);
      expect(kayit()).toMatchObject({ oto: { raporAt: t0 + 16 * DK, hata: null } });
    } finally {
      warn.mockRestore();
    }
  });

  it('panelin elindeki rapor 24 saatte eskimeden tazelenir: 20 saatte bir, gün kapalıyken de (menü ucuna yeniden gidilmez); ilk rapor gün açıkken', async () => {
    const t0 = Date.now();
    // Gün kapalıyken geçiş dönemine girilen kasa ilk raporu gece çıkarmaz (menü çekilmez)
    await karmaKasa('karma');
    expect(await pm.otomatikTur({ now: t0 })).toBeNull();
    expect(raporIstekleri()).toHaveLength(0);
    gunAc();
    await pm.panelMenuTuru({ now: t0 });
    expect(raporIstekleri()).toHaveLength(1);
    const menu = panel.menuIstekleri().length;
    gunKapat();
    // 20 saat dolmadan gece tazeleme yok
    expect(await pm.otomatikTur({ now: t0 + 19 * SA })).toBeNull();
    expect(raporIstekleri()).toHaveLength(1);
    // 20 saat sonra gün kapalıyken de aynı rapor yeniden gider (panel 24 saatte eski sayar); az önce uygulanan liste kullanılır
    expect(await pm.otomatikTur({ now: t0 + 20 * SA + DK })).toBe('rapor');
    expect(raporIstekleri()).toHaveLength(2);
    expect(panel.menuIstekleri()).toHaveLength(menu);
    expect(kayit()).toMatchObject({ oto: { raporAt: t0 + 20 * SA + DK, gonderimAt: t0 + 20 * SA + DK } });

    // Süzgeçte tutulan rapor `raporAt`'ı ilerletse de panelin raporunun yaşı son gönderimden ölçülür
    const g = t0 + 20 * SA + DK;
    settings.setSyncState('panel.menu', { ...kayit(), oto: { ...kayit()!.oto, raporAt: g + 19 * SA } });
    expect(await pm.otomatikTur({ now: g + 20 * SA })).toBe('rapor');
    expect(raporIstekleri()).toHaveLength(3);
  });

  it('kip site iken (Tuzla) hiçbir yeni istek ve yazım yok: gün kapanışı, turlar ve kendiliğinden tur', async () => {
    settings.setSyncState('panel.menu', { kip: 'site', alan: true });
    panel.kaynak = 'panel';
    await baglanti.pullConnections();
    const once = urunDokumu();
    const istek = panel.istekler.length;
    await pm.onPanelMenuDayClosed({ now: Date.now() });
    await pm.panelMenuTuru({ now: Date.now() + SA });
    expect(await pm.otomatikTur({ now: Date.now() + 2 * SA }, { gunKapandi: true })).toBeNull();
    gunAc();
    await pm.panelMenuTuru({ now: Date.now() + 3 * SA });
    expect(await pm.otomatikTur({ now: Date.now() + 30 * SA })).toBeNull();
    expect(panel.istekler.slice(istek)).toEqual([]);
    expect(site.calls).toEqual([]);
    expect(urunDokumu()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('site');
    expect(kayit()).not.toHaveProperty('oto');
    expect(await yedekler('panele-gecis')).toEqual([]);
  });
});

describe('kendiliğinden geçiş (gün kapalıyken)', () => {
  it('panel istiyor, gün kapalı, engel yok: gün kapanınca kasa kendisi geçer; adlı yedek, denetim kaydında Otomatik', async () => {
    await karmaKasa('panel');
    const yedekOnce = (await yedekler('panele-gecis')).length;
    // Zamanlayıcının olayı: önce bekleyen kip, sonra geçiş
    jobs.onJobEvent({ topic: 'cash', kind: 'day.closed' } as LiveEvent);
    await vi.waitFor(() => expect(pm.panelMenuKipi()).toBe('panel'), { timeout: 10_000 });
    expect(kayit()).toMatchObject({ kip: 'panel', gecis: { yon: 'panel', kim: pm.OTOMATIK_KIM }, oto: { gecisSonuc: 'gecti' } });
    expect((await yedekler('panele-gecis')).length).toBe(yedekOnce + 1);
    expect(String(kayit()!.yedek)).toMatch(/panele-gecis-oncesi-\d{8}-\d{6}\.db$/);
    const d = denetim('menu.kaynak').at(-1)!;
    expect(d.message).toMatch(/^Menünün kaynağı Asil yönetim paneli oldu \(Otomatik, gün kapalıyken\): \d+ ürün eşlendi/);
    // Satırlar ve kimlikler aynı: yalnız etiket değişti
    expect(urunler().map((p) => p.id).sort()).toEqual(baslangic.map((p) => p.id).sort());
    expect(urunler().filter((p) => p.extSource === 'laffogato')).toEqual([]);
  });

  it('gün açıkken geçmez ve menüye bir şey yazmaz; gün kapanınca geçer', async () => {
    const baslangicAni = Date.now();
    gunAc();
    await karmaKasa('panel');
    const once = urunDokumu();
    await pm.panelMenuTuru({ now: Date.now() });
    expect(await pm.otomatikTur({ now: Date.now() + SA }, { gunKapandi: true })).not.toBe('gecti');
    await pm.onPanelMenuDayClosed({ now: Date.now() + 2 * SA });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(urunDokumu()).toBe(once);
    expect(denetim('menu.kaynak').filter((a) => a.message.includes('Otomatik') && a.at >= baslangicAni)).toEqual([]);
    expect(kayit()!.oto?.gecisAt ?? 0).toBe(0);
    gunKapat();
    await pm.onPanelMenuDayClosed({ now: Date.now() + 3 * SA, backup: async () => '/yedekler/asilpos-panele-gecis-oncesi-test.db' });
    expect(pm.panelMenuKipi()).toBe('panel');
  });

  it('engel varsa geçmez, rapor panele gider; saatte en çok bir yeniden deneme, aynı rapor 20 saat içinde yeniden gitmez', async () => {
    const t0 = Date.now();
    await karmaKasa('panel');
    const latte = temizKalemler.find((k) => k.name === 'Latte')!;
    panel.degistir((p) => (p.items = temizKalemler.map((k) => (k.id === latte.id ? { ...k, priceMinor: k.priceMinor + 500 } : k))));
    await baglanti.pullConnections();
    const once = urunDokumu();
    const yedekOnce = (await yedekler('panele-gecis')).length;
    let yedekCagrisi = 0;
    const backup = async () => {
      yedekCagrisi++;
      return '/yedekler/asilpos-panele-gecis-oncesi-test.db';
    };
    await pm.onPanelMenuDayClosed({ now: t0, backup });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(urunDokumu()).toBe(once);
    expect(yedekCagrisi).toBe(0);
    expect((await yedekler('panele-gecis')).length).toBe(yedekOnce);
    expect(panel.raporGovdeleri).toHaveLength(1);
    expect(panel.raporGovdeleri[0]).toMatchObject({ engelleyen: 1, kip: 'karma', kaynak: 'panel' });
    expect(kayit()).toMatchObject({ rapor: { engelleyen: 1, panele: 'panel' }, oto: { gecisAt: t0, gecisSonuc: 'gecis_engelli' } });
    expect(kayit()!.lastError ?? null).toBeNull();

    // Saat dolmadan yeniden denenmez (istek de gitmez)
    const istek = panel.menuIstekleri().length;
    expect(await pm.otomatikTur({ now: t0 + 30 * DK, backup })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istek);
    // Bir saat sonra yeniden: rapor yeniden çıkar, aynı olduğu için panele gitmez
    expect(await pm.otomatikTur({ now: t0 + 61 * DK, backup })).toBe('gecilmedi');
    expect(panel.menuIstekleri()).toHaveLength(istek + 1);
    expect(panel.raporGovdeleri).toHaveLength(1);
    // 24 saat sonra aynı rapor yeniden gider
    expect(await pm.otomatikTur({ now: t0 + 25 * SA, backup })).toBe('gecilmedi');
    expect(panel.raporGovdeleri).toHaveLength(2);
    expect(yedekCagrisi).toBe(0);
    expect(urunDokumu()).toBe(once);

    // Engel kalkınca sonraki denemede geçer
    panel.degistir((p) => (p.items = temizKalemler.map((k) => ({ ...k }))));
    expect(await pm.otomatikTur({ now: t0 + 27 * SA, backup })).toBe('gecti');
    expect(yedekCagrisi).toBe(1);
    expect(pm.panelMenuKipi()).toBe('panel');
  });

  it('yedek alınamazsa geçmez, kırmızı hata yok; bir saat sonra yeniden dener', async () => {
    const t0 = Date.now();
    await karmaKasa('panel');
    const once = urunDokumu();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      await pm.onPanelMenuDayClosed({
        now: t0,
        backup: async () => {
          throw new Error('disk dolu');
        },
      });
    } finally {
      warn.mockRestore();
    }
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(urunDokumu()).toBe(once);
    expect(kayit()).toMatchObject({ oto: { gecisSonuc: 'yedek_yok' } });
    expect(kayit()!.lastError ?? null).toBeNull();
    expect(kayit()!.kipHata ?? null).toBeNull();
    expect(await pm.otomatikTur({ now: t0 + 30 * DK, backup: async () => '/yedekler/x-panele-gecis-oncesi.db' })).toBeNull();
    expect(await pm.otomatikTur({ now: t0 + 61 * DK, backup: async () => '/yedekler/x-panele-gecis-oncesi.db' })).toBe('gecti');
    expect(pm.panelMenuKipi()).toBe('panel');
  });

  it('elle siteye dönüşten sonra kendiliğinden yeniden geçmez; panelin isteği panel → karma → panel olunca ya da elle geçiş başlatılınca kilit kalkar', async () => {
    const backup = async () => '/yedekler/asilpos-oto-test.db';
    const t0 = Date.now();
    await karmaKasa('panel');
    expect(await pm.otomatikTur({ now: t0, backup }, { gunKapandi: true })).toBe('gecti');
    // Kasada "Menüyü yeniden siteden al"
    await h.ok('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(kayit()).toMatchObject({ otoKilit: true, istenen: 'panel' });
    expect((await h.ok<{ panelMenu: { kilit: boolean } }>('patron', 'GET', '/sync/status')).panelMenu.kilit).toBe(true);
    // Panel `panel` demeye devam ediyor: gün kapanışı, saatlik turlar geçmez
    await baglanti.pullConnections();
    await pm.onPanelMenuDayClosed({ now: t0 + SA, backup });
    expect(await pm.otomatikTur({ now: t0 + 3 * SA, backup })).not.toBe('gecti');
    expect(pm.panelMenuKipi()).toBe('karma');

    // Panelin isteği karma'ya döndü: kilit kalkar; yeniden panel olunca kasa kendisi geçer
    panel.kaynak = 'karma';
    await baglanti.pullConnections();
    expect(kayit()).toMatchObject({ otoKilit: false, istenen: 'karma' });
    expect(await pm.otomatikTur({ now: t0 + 4 * SA, backup })).not.toBe('gecti');
    panel.kaynak = 'panel';
    await baglanti.pullConnections();
    expect(await pm.otomatikTur({ now: t0 + 4 * SA + 5 * DK, backup })).toBe('gecti');
    expect(pm.panelMenuKipi()).toBe('panel');

    // Yeniden siteye dönüş, sonra yetkili biri elle geçişi başlatır (gün açıkken: geçmez ama kilit kalkar); gün kapanınca geçer
    await h.ok('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
    expect(kayit()).toMatchObject({ otoKilit: true });
    gunAc();
    expect(await h.call('mudur', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).toMatchObject({ status: 409, json: { code: 'gun_acik' } });
    expect(kayit()).toMatchObject({ otoKilit: false });
    gunKapat();
    await pm.onPanelMenuDayClosed({ now: t0 + 6 * SA, backup });
    expect(pm.panelMenuKipi()).toBe('panel');
  });

  it('rapor ya da geçiş sürerken kendiliğinden tetik sessizce atlanır (hata yok, deneme sayılmaz)', async () => {
    const t0 = Date.now();
    gunAc();
    await karmaKasa('karma');
    // Elle rapor yoldayken (menü ucu yanıtı bekletilir) kendiliğinden tur
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((r) => (birak = r));
    const { signedFetch } = await import('../server/lib/signature');
    const yavas: typeof signedFetch = async (...args) => {
      await bekle;
      return signedFetch(...args);
    };
    const elle = pm.panelGecisiDene({ now: t0, fetchImpl: yavas });
    const err = vi.spyOn(console, 'error');
    expect(await pm.otomatikTur({ now: t0 })).toBeNull();
    expect(kayit()?.oto?.denemeAt).toBeUndefined();
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
    birak();
    expect(await elle).toMatchObject({ engelleyen: 0, panele: 'panel' });
    // Elle giden rapor da süzgece girer: hemen ardından aynı öz kendiliğinden yeniden gitmez
    expect(await pm.otomatikTur({ now: t0 + DK })).toBe('rapor');
    expect(raporIstekleri()).toHaveLength(1);
  });
});

describe('AsilPOS Uzaktan: menu.panel komutu', () => {
  let seq = 0;
  async function komut(veri: unknown, rol: UyeRolu = 'sahip', at = Date.now()): Promise<KomutSonucu> {
    const d = komutDogrula('menu.panel', veri);
    if (!d.ok) throw new Error(d.hata);
    const { identity } = await import('../server/sync/merkez');
    const base = { id: `k_oto${String(++seq).padStart(4, '0')}abcdefghijklm`, tur: d.tur, veri: d.veri, at, kim: 'yonetici@ornek.test', kurulum: identity().id, rol };
    const k: KomutKaydi = { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', BULUT_ANAHTARI).update(imzaMetni(base)).digest('base64url') };
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    await kontrolYaniti({ durumIste: false, komutlar: [k] });
    return (settings.getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? []).find((s) => s.id === k.id)!;
  }

  it('doğrulama, rol kapısı ve özet: sahip ve yönetici; izleyici, kasiyer ve garson reddedilir; kasa türü ve menü özetini bildirir', async () => {
    expect(komutDogrula('menu.panel', { islem: 'sil' })).toMatchObject({ ok: false });
    expect(komutDogrula('menu.panel', { islem: 'gec', fazla: 1 })).toEqual({ ok: true, tur: 'menu.panel', veri: { islem: 'gec' } });
    expect(uyeYapabilir('sahip', 'menu.panel')).toBe(true);
    expect(uyeYapabilir('yonetici', 'menu.panel')).toBe(true);
    expect(uyeYapabilir('izleyici', 'menu.panel')).toBe(false);
    await karmaKasa('panel');
    // Kasadaki uçlar: kasiyer ve garson `senkron.yonet` taşımaz
    for (const kisi of ['kasa', 'garson']) {
      expect((await h.call(kisi, 'POST', '/sync/panel-menu/gecis/dene')).status).toBe(403);
      expect((await h.call(kisi, 'POST', '/sync/panel-menu/gecis')).status).toBe(403);
    }
    const izleyici = await komut({ islem: 'dene' }, 'izleyici');
    expect(izleyici).toMatchObject({ durum: 'reddedildi', mesaj: 'Yalnız görme yetkisi olan üye değişiklik yapamaz' });
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    const d = kontrolDurumu();
    expect(d.turler).toContain('menu.panel');
    expect(d.menu).toEqual({ kip: 'karma', istenen: 'panel', kilit: false, sube: 'marina', uygulanan: null });
  });

  it('dene: rapor çıkar, sonuç sade Türkçe; gec: gün açıkken geçmez, engelde geçmez, gün kapalı ve engelsiz geçer; eskimiş istek reddedilir', async () => {
    gunAc();
    await karmaKasa('panel');
    const dene = await komut({ islem: 'dene' }, 'yonetici');
    expect(dene).toMatchObject({ durum: 'uygulandi', mesaj: 'Rapor çıktı: engel yok, menü tamamen panelden alınabilir; rapor Asil yönetim paneline gitti' });
    expect(dene.ozet).toBe('Menüyü panelden almayı dene (rapor)');
    expect(kayit()).toMatchObject({ rapor: { engelleyen: 0 } });

    // Geçişi uzaktan yalnız sahip başlatır (kasada patron PIN'iyle; 14 Aralık 2026); rapor yöneticiye de açık
    const yonetici = await komut({ islem: 'gec' }, 'yonetici');
    expect(yonetici).toMatchObject({ durum: 'reddedildi', mesaj: 'Menüyü tamamen panelden almayı uzaktan yalnız sahip başlatır' });
    const acik = await komut({ islem: 'gec' });
    expect(acik).toMatchObject({ durum: 'reddedildi', mesaj: 'Gün açıkken panele geçilmez: önce günü kapatın' });
    expect(pm.panelMenuKipi()).toBe('karma');

    gunKapat();
    const latte = temizKalemler.find((k) => k.name === 'Latte')!;
    panel.degistir((p) => (p.items = temizKalemler.map((k) => (k.id === latte.id ? { ...k, kdv: k.kdv === 20 ? 10 : 20 } : k))));
    const engel = await komut({ islem: 'gec' });
    expect(engel).toMatchObject({ durum: 'reddedildi', mesaj: 'Geçiş yapılmadı: raporda 1 engelleyen satır var' });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(panel.raporGovdeleri.at(-1)).toMatchObject({ engelleyen: 1 });

    const eski = await komut({ islem: 'gec' }, 'sahip', Date.now() - 31 * DK);
    expect(eski).toMatchObject({ durum: 'reddedildi', mesaj: 'Menü isteği eskidi: 30 dakika içinde kasaya ulaşmadı' });

    panel.degistir((p) => (p.items = temizKalemler.map((k) => ({ ...k }))));
    const gec = await komut({ islem: 'gec' });
    expect(gec.durum).toBe('uygulandi');
    expect(gec.mesaj).toMatch(/^Geçildi: menü artık Asil yönetim panelinden geliyor \(\d+ ürün eşlendi\); önce yedek alındı$/);
    expect(gec.ozet).toBe('Menüyü tamamen panelden al');
    expect(pm.panelMenuKipi()).toBe('panel');
    expect(kayit()!.gecis.kim).toBe('Uzaktan (yonetici@ornek.test)');
  });
});

describe('AsilPOS Uzaktan: menü kaynağı kartı', () => {
  it('yalnız menu.panel’i bildiren kasada ve geçiş döneminde görünür; geçiş yalnız panel istiyorken, gün kapalıyken ve kasa bağlıyken', async () => {
    const { KOMUT_TURLERI, KONTROL_SURUM } = await import('@shared/kontrol');
    const { menuPanelNedeni, MENU_PANEL_ADLARI } = await import('../src/pages/kontrol/yardimci');
    const simdi = 10_000_000;
    const durum = (over: Record<string, unknown> = {}) => ({ v: KONTROL_SURUM, at: 1, acik: true, turler: [...KOMUT_TURLERI], anahtar: 'x', personel: [], roller: [], servisModu: 'masa', gun: null, menu: { kip: 'karma', istenen: 'panel', kilit: false }, ...over });
    const p = (over: Record<string, unknown> = {}, rol: UyeRolu = 'yonetici', sonGorulme = simdi - 1000) =>
      ({ ben: { eposta: 'y@ornek.test', rol }, demo: false, kasa: { sonGorulme }, bekleyen: [], durum: durum(over) }) as unknown as Parameters<typeof menuPanelNedeni>[0];
    expect(MENU_PANEL_ADLARI).toEqual({ dene: 'Menüyü panelden almayı dene', gec: 'Menüyü tamamen panelden al', geri: 'Menüyü yine siteden al' });
    expect(menuPanelNedeni(p({}, 'sahip'), simdi)).toEqual({ dene: null, gec: null });
    // Yönetici raporu alır, geçişi yalnız sahip başlatır (kasada patron PIN'iyle, 14 Aralık 2026)
    expect(menuPanelNedeni(p(), simdi)).toEqual({ dene: null, gec: 'Menüyü tamamen panelden almayı uzaktan yalnız sahip başlatır' });
    // Eski kasa (türü bildirmez) ya da menü özeti yok ya da kip karma değil: kart hiç görünmez
    expect(menuPanelNedeni(p({ turler: KOMUT_TURLERI.filter((t) => t !== 'menu.panel') }), simdi)).toBeNull();
    expect(menuPanelNedeni(p({ menu: undefined }), simdi)).toBeNull();
    expect(menuPanelNedeni(p({ menu: { kip: 'site', istenen: 'panel', kilit: false } }), simdi)).toBeNull();
    expect(menuPanelNedeni(p({ menu: { kip: 'panel', istenen: 'panel', kilit: false } }), simdi)).toBeNull();
    // Geçiş: panel istemiyor, gün açık
    expect(menuPanelNedeni(p({ menu: { kip: 'karma', istenen: 'karma', kilit: false } }, 'sahip'), simdi)).toMatchObject({ dene: null, gec: expect.stringMatching(/yapılmadan geçilmez/) });
    expect(menuPanelNedeni(p({ gun: { id: 'g', z: 1, acilis: 0, acan: null } }, 'sahip'), simdi)).toMatchObject({ dene: null, gec: expect.stringMatching(/gün açık/) });
    // Yalnız görür ve çevrimdışı kasa
    expect(menuPanelNedeni(p({}, 'izleyici'), simdi)!.dene).toBeTruthy();
    expect(menuPanelNedeni(p({}, 'sahip', simdi - 3600_000), simdi)!.dene).toMatch(/çevrimdışı/);
  });
});
