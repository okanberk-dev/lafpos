import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvent } from '@shared/events';
import type { PanelMenuDurumu } from '@shared/panel-menu';
import { type Harness, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Menünün kaynağı (kip) ve sürüm uyumu (docs/03-ENTEGRASYON.md §4e; tasarım lafmaliyet
 * `docs/planlar/kasa-menu-panelden.md` §3.4, §4.2, §5.1, §11.4). Canlıdaki durum bugün her şubede `site`: bu kipte kasa
 * panelin menü ucuna HİÇ istek atmaz (istek sayacıyla kanıt) ve hiçbir şey yazmaz. Kip yalnız panelin açıkça söylediği
 * değerle değişir: alanı olmayan yanıt (eski panel), tanınmayan değer, 404 ve bağlantısız kasa kipi oynatmaz.
 */
const ANAHTAR = 'm'.repeat(44);

let h: Harness;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let jobs: typeof import('../server/jobs');

let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const yedek = async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261130-0900.db';

async function tur(backup: () => Promise<string> = yedek) {
  await baglanti.pullConnections();
  return pm.panelMenuTuru({ now: saat(), backup });
}

/** Zamanlayıcının gerçek turu (bağlantı sorusu, bekleyenler, arka planda menü turu) ve arka planın bitmesi */
async function zamanlayiciTuru() {
  await baglanti.connectionsTick();
  await new Promise((r) => setTimeout(r, 30));
}

const urunler = () => client.db.select().from(client.schema.products).all();
const kayit = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown> | undefined;
const denetim = () => client.db.select().from(client.schema.auditLog).all();
const kart = async () => (await h.ok<{ panelMenu: PanelMenuDurumu }>('mudur', 'GET', '/sync/status')).panelMenu;
const dokum = () => JSON.stringify([urunler(), client.db.select().from(client.schema.categories).all(), denetim().length]);
const acikGun = () => client.db.select().from(client.schema.businessDays).where(isNull(client.schema.businessDays.closedAt)).get();

/** Gün açılır; aynı iş günü daha önce kapatıldıysa (denemeler arası) yeniden açılır */
async function gunAc() {
  if (acikGun()) return;
  const son = client.db.select().from(client.schema.businessDays).all().at(-1);
  if (son) client.db.update(client.schema.businessDays).set({ closedAt: null }).where(eq(client.schema.businessDays.id, son.id)).run();
  else await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
}
function gunKapat() {
  client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).where(isNull(client.schema.businessDays.closedAt)).run();
}

beforeAll(async () => {
  panel = sahteMenuPaneli({ anahtar: ANAHTAR, hiz: 100_000 });
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp();
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
  jobs = await import('../server/jobs');
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  h?.cleanup();
});

/** Her deneme temiz kasayla: kip kaydı ve panelden gelmiş ürünler yok, sahte panel `site` kipinde ve dolu */
beforeEach(() => {
  const { db, schema } = client;
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'panel.menu')).run();
  db.delete(schema.products).where(eq(schema.products.extSource, 'panel')).run();
  db.delete(schema.categories).where(eq(schema.categories.extSource, 'panel')).run();
  gunKapat();
  pm.resetPanelMenu();
  Object.assign(panel, { kaynak: 'site', menuAlani: true, menuUcu: true, zorla: null, ag: false, anahtar: ANAHTAR, sube: 'marina' });
  panel.items = [kalem('184', 'Etkinlik bileti', 25000), kalem('207', 'Karaoke saati', 45000, { kdv: 20, service: true })];
  panel.istekler.length = 0;
  panel.raporlar.length = 0;
});

describe("kip 'site' (bugünkü canlı durum): menü ucuna sıfır istek, sıfır değişiklik", () => {
  it('bağlantı soruları, değişen işaret, yeniden başlama, gün açılışı ve gün kapanışı: hiçbiri istek atmaz', async () => {
    const { bus } = await import('../server/lib/events');
    const once = dokum();
    const kayitlar = denetim().length;
    bus.on('event', jobs.onJobEvent);
    try {
      // Gün kapalıyken ve açıkken zamanlayıcının gerçek turu
      await zamanlayiciTuru();
      await gunAc();
      await new Promise((r) => setTimeout(r, 30));
      await zamanlayiciTuru();
      // Panelde menü değişir (işaret oynar): `site` kipinde kasa yine sormaz
      panel.degistir((p) => (p.items = [...p.items, kalem('301', 'Limonata', 9000)]));
      await zamanlayiciTuru();
      // Kasa yeniden başlar
      pm.resetPanelMenu();
      await zamanlayiciTuru();
      // Gün kapanır (bekleyen kip yok: yedek de alınmaz), yeniden açılır
      jobs.onJobEvent({ topic: 'cash', kind: 'day.closed' } as LiveEvent);
      jobs.onJobEvent({ topic: 'cash', kind: 'day.reopened' } as LiveEvent);
      await new Promise((r) => setTimeout(r, 30));
      // Doğrudan çağrı da istek atmaz
      expect(await pm.panelMenuEsitle()).toEqual({ durum: 'atlandi' });
      expect(await pm.onPanelMenuDayOpened()).toBeNull();
      expect(pm.panelMenuGerekli()).toBeNull();
    } finally {
      bus.off('event', jobs.onJobEvent);
    }
    // İstek sayacı: bağlantı sorusu gitti, menü ucuna tek istek yok
    expect(panel.istekler.filter((i) => i.path === '/api/panel/pos/baglanti').length).toBeGreaterThanOrEqual(4);
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(panel.raporlar).toHaveLength(0);
    // Hiçbir ürün, kategori ve denetim kaydı yazılmadı (gün açılışının kendi kaydı dışında panel menüsünden kayıt yok)
    expect(JSON.parse(dokum()).slice(0, 2)).toEqual(JSON.parse(once).slice(0, 2));
    expect(denetim().slice(kayitlar).filter((a) => a.action === 'menu.sync' || a.action === 'menu.kaynak')).toEqual([]);
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
    expect(pm.panelMenuKipi()).toBe('site');
    expect(kayit()).toMatchObject({ alan: true, istenen: 'site', isaret: panel.isaret() });
    expect(kayit()).not.toHaveProperty('kip');
    expect(await kart()).toMatchObject({ bagli: true, site: false, kip: 'site', istenen: 'site', bekleyen: null, urun: 0, kaldirilan: 0, lastSuccessAt: null, lastError: null });
    // Yedek alınmadı
    const { env } = await import('../server/env');
    const dir = join(env.dataDir, 'backups');
    expect(existsSync(dir) ? readdirSync(dir).filter((f) => f.includes('menu-kaynagi')) : []).toEqual([]);
  });

  it('işaret değişmedikçe bağlantı sorusu kayda da yazmaz', async () => {
    await tur();
    const { db, schema } = client;
    const ilk = db.select().from(schema.syncState).where(eq(schema.syncState.key, 'panel.menu')).get()!;
    await new Promise((r) => setTimeout(r, 5));
    await tur();
    await tur();
    expect(db.select().from(schema.syncState).where(eq(schema.syncState.key, 'panel.menu')).get()!.updatedAt).toBe(ilk.updatedAt);
    expect(panel.menuIstekleri()).toHaveLength(0);
  });
});

describe('eski panel, tanınmayan kip, bağlantısız kasa: bugünkü davranış', () => {
  it("bağlantı yanıtında menu alanı yoksa kip değişmez, menü ucuna gidilmez, kayıt bile açılmaz", async () => {
    panel.menuAlani = false;
    panel.kaynak = 'karma';
    await gunAc();
    await zamanlayiciTuru();
    expect(await tur()).toBeNull();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(kayit()).toBeUndefined();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(await kart()).toMatchObject({ kip: 'site', istenen: null, urun: 0 });
  });

  it("tanınmayan kip değeri ve kendiliğinden uygulanmayan 'panel' kipi: kasa bugünkü gibi sürer, kart söyler", async () => {
    await gunAc();
    panel.kaynak = 'yepyeni-kip';
    expect(await tur()).toBeNull();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(kayit()).toMatchObject({ istenen: null });
    expect(kayit()).not.toHaveProperty('bekleyen');

    panel.kaynak = 'panel';
    panel.degistir(() => undefined);
    expect(await tur()).toBeNull();
    gunKapat();
    expect(await tur()).toBeNull();
    await gunAc();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toBeNull();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
    expect(await kart()).toMatchObject({ kip: 'site', istenen: 'panel', bekleyen: null });
    // Kart bunu söyler
    const page = turkceKaynak('src/pages/admin/IntegrationAdmin.tsx');
    expect(page).toContain("{m.istenen === 'panel' && gecis && !m.kilit && <span className={DETAIL}>Asil yönetim paneli menünün tamamını panelden göndermek istiyor. Gün kapalıyken engel yoksa kasa kendisi geçer (önce yedek alır)");
    expect(page).toContain('kasa kendiliğinden geçmez: geçmek için gün kapalıyken “{GECIS_ADI.gec}”');
  });

  it('panel bağlantısı olmayan kasa: kayıtta ne yazarsa yazsın site gibi davranır, hiç istek atmaz', async () => {
    const { env } = await import('../server/env');
    const { setSyncState } = await import('../server/lib/settings');
    await gunAc();
    setSyncState('panel.menu', { kip: 'karma', alan: true, isaret: '9.0', bekleyen: 'karma' });
    for (const eksik of [{ lafmaliyetUrl: '' }, { lafmaliyetToken: 'kisa' }]) {
      Object.assign(env, eksik);
      try {
        expect(pm.panelMenuBagli()).toBe(false);
        expect(pm.panelMenuKipi()).toBe('site');
        expect(await pm.panelMenuTuru({ now: saat() })).toBeNull();
        expect(await pm.onPanelMenuDayOpened({ now: saat() })).toBeNull();
        expect(await pm.panelMenuEsitle({ now: saat() })).toEqual({ durum: 'atlandi' });
        expect(await pm.panelKipUygula({ backup: yedek })).toBe(false);
        expect(await kart()).toMatchObject({ bagli: false, kip: 'site' });
      } finally {
        Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
      }
    }
    // Şube seçilmemiş kasa da öyle
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ branchId: '' });
    try {
      expect(pm.panelMenuBagli()).toBe(false);
      expect(await pm.panelMenuTuru({ now: saat() })).toBeNull();
    } finally {
      updateSettings({ branchId: 'marina' });
    }
    expect(panel.istekler).toHaveLength(0);
  });
});

describe('geçiş dönemine giriş ve çıkış', () => {
  it('gün açıkken öğrenilen karma bekler: kip site kalır, istek gitmez; gün kapanınca yedekle uygulanır', async () => {
    await gunAc();
    panel.kaynak = 'karma';
    expect(await tur()).toBeNull();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(await kart()).toMatchObject({ kip: 'site', istenen: 'karma', bekleyen: 'karma' });
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);

    // Gün kapanır: zamanlayıcının olayı kipi gerçek yedekle uygular
    gunKapat();
    jobs.onJobEvent({ topic: 'cash', kind: 'day.closed' } as LiveEvent);
    await vi.waitFor(() => expect(pm.panelMenuKipi()).toBe('karma'), { timeout: 5000 });
    const { env } = await import('../server/env');
    const dosya = String(kayit()!.yedek);
    expect(dosya).toMatch(/menu-kaynagi-oncesi-\d{8}-\d{6}\.db$/);
    expect(existsSync(join(env.dataDir, 'backups', dosya))).toBe(true);
    expect(await kart()).toMatchObject({ kip: 'karma', bekleyen: null, kipHata: null });
    // Gün kapalı: hâlâ istek yok. Gün açılınca ürünler gelir
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(0);
    await gunAc();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    expect(urunler().filter((p) => p.extSource === 'panel').map((p) => p.name).sort()).toEqual(['Etkinlik bileti', 'Karaoke saati']);
  });

  it('yedek alınamazsa geçiş yapılmaz; neden kartta, sonraki soruda yeniden denenir', async () => {
    panel.kaynak = 'karma';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(
      await tur(async () => {
        throw new Error('ENOSPC');
      }),
    ).toBeNull();
    warn.mockRestore();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(await kart()).toMatchObject({ kip: 'site', bekleyen: 'karma', kipHata: 'Geçiş başlamadı: önce alınması gereken yedek yazılamadı (disk dolu olabilir). Gün kapalıyken yeniden denenecek' });
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(await tur()).toBeNull();
    expect(await kart()).toMatchObject({ kip: 'karma', bekleyen: null, kipHata: null });
  });

  it('panel vazgeçerse (yeniden site) bekleyen düşer; karma kasada site hemen uygulanır, istekler kesilir, ürünler kalır', async () => {
    await gunAc();
    panel.kaynak = 'karma';
    await tur();
    expect(kayit()).toMatchObject({ bekleyen: 'karma' });
    panel.kaynak = 'site';
    await tur();
    expect(kayit()).toMatchObject({ bekleyen: null, istenen: 'site' });
    gunKapat();
    await tur();
    expect(pm.panelMenuKipi()).toBe('site');

    // Karma kasa: ürünler gelmiş
    panel.kaynak = 'karma';
    await tur();
    await gunAc();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    const gelen = urunler().filter((p) => p.extSource === 'panel');
    expect(gelen).toHaveLength(2);
    // Panel şubeyi siteye alır: bağlantı yanıtı söyler, kasa gün açıkken de hemen uygular
    panel.degistir((p) => (p.kaynak = 'site'));
    const istekler = panel.menuIstekleri().length;
    expect(await tur()).toBeNull();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(denetim().at(-1)).toMatchObject({ action: 'menu.kaynak', message: 'Menünün kaynağı değişti: Kasa (bugünkü gibi). Asil yönetim panelinden ürün alınmaz; panelden gelmiş ürünler kasada olduğu gibi kalır' });
    panel.degistir(() => undefined);
    pm.resetPanelMenu();
    expect(await tur()).toBeNull();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    // Ürünler silinmez, işaretlenmez: olduğu gibi kalır
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual(gelen);
    expect(await kart()).toMatchObject({ kip: 'site', urun: 2 });
  });

  it("menü ucu 'site' derse (bağlantı yanıtından önce) kasa hiçbir ürünü yazmaz, kaldırmaz; yalnız kipi öğrenir", async () => {
    panel.kaynak = 'karma';
    await tur();
    await gunAc();
    await pm.onPanelMenuDayOpened({ now: saat() });
    const once = urunler();
    expect(once.filter((p) => p.extSource === 'panel')).toHaveLength(2);
    // Bağlantı sorusu eski kipi söylemişken panel kipi değiştirir: menü ucunun yanıtı `site`, kalemler boş
    panel.degistir((p) => (p.kaynak = 'site'));
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('panel.menu', { ...kayit(), isaret: panel.isaret() });
    expect(await pm.panelMenuTuru({ now: saat() })).toMatchObject({ durum: 'kip', status: 200 });
    expect(pm.panelMenuKipi()).toBe('site');
    expect(urunler()).toEqual(once);
    expect(await kart()).toMatchObject({ kip: 'site', istenen: 'site', urun: 2, kaldirilan: 0 });
  });
});

describe('çekim sürerken kip değişirse', () => {
  it('yanıt gelmeden kasa siteye dönmüşse gelen liste uygulanmaz', async () => {
    const { signedFetch } = await import('../server/lib/signature');
    const { setSyncState } = await import('../server/lib/settings');
    panel.kaynak = 'karma';
    await tur();
    await gunAc();
    // İstek yoldayken bağlantı sorusu şubenin siteye alındığını söyler
    const araya: typeof signedFetch = async (...args) => {
      const res = await signedFetch(...args);
      setSyncState('panel.menu', { ...kayit(), kip: 'site' });
      return res;
    };
    const once = dokum();
    expect(await pm.onPanelMenuDayOpened({ now: saat(), fetchImpl: araya })).toEqual({ durum: 'atlandi' });
    expect(panel.menuIstekleri()).toHaveLength(1);
    expect(dokum()).toBe(once);
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
  });
});

describe("karma kasada panel 'panel' kipini isterse ya da geri alınırsa", () => {
  async function karmaKasa() {
    panel.kaynak = 'karma';
    await tur();
    await gunAc();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
  }

  it("'panel' kipi kendiliğinden uygulanmaz: kasa karma'da kalır, siteye bağlı kalemi açmaz, kendi ürünlerini eşitlemeyi sürdürür", async () => {
    await karmaKasa();
    const latte = urunler().find((p) => p.name === 'Latte')!;
    panel.degistir((p) => {
      p.kaynak = 'panel';
      // `panel` kipinde liste siteye bağlı kalemleri de taşır
      p.items = [kalem('184', 'Etkinlik bileti', 27000, { rev: 2 }), kalem('207', 'Karaoke saati', 45000, { kdv: 20, service: true }), kalem('500', 'Latte', latte.price + 900, { siteMenuId: latte.siteMenuId })];
    });
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(urunler().find((p) => p.extSource === 'panel' && p.extId === '184')).toMatchObject({ price: 27000 });
    // Siteden gelen ürün yeniden etiketlenmez, fiyatı panelden yazılmaz, ikizi açılmaz
    expect(urunler().filter((p) => p.siteMenuId === latte.siteMenuId)).toEqual([latte]);
    expect(urunler().find((p) => p.extSource === 'panel' && p.extId === '500')).toBeUndefined();
    expect(await kart()).toMatchObject({ kip: 'karma', istenen: 'panel' });
    // Kasa panele uyguladığı kipi söyler: karma
    panel.degistir(() => undefined);
    await tur();
    expect(panel.raporlar.at(-1)).toMatchObject({ kip: 'karma' });
  });

  it('panel geri alınırsa (menu alanı ve uç yok): kip karma kalır, menü ucuna gidilmez, son menüyle sürer', async () => {
    await karmaKasa();
    const once = dokum();
    const istekler = panel.menuIstekleri().length;
    panel.menuAlani = false;
    panel.menuUcu = false;
    pm.resetPanelMenu();
    expect(await tur()).toBeNull();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(kayit()).toMatchObject({ kip: 'karma', alan: false });
    expect(dokum()).toBe(once);
    // Panel yeniden gelince kaldığı yerden
    panel.menuAlani = true;
    panel.menuUcu = true;
    expect(await tur()).toMatchObject({ status: 304 });
  });

  it("404'te kip aynı kalır (alan varken uç yoksa): hata sayılmaz", async () => {
    await karmaKasa();
    panel.degistir(() => undefined);
    panel.menuUcu = false;
    expect(await tur()).toMatchObject({ durum: 'hata', status: 404 });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(await kart()).toMatchObject({ kip: 'karma', lastError: null, urun: 2 });
  });
});

describe('belgeler ve kural', () => {
  it("AGENTS.md kural 6: menü ucu kendi zamanlayıcısıyla yoklanmaz", () => {
    const agents = readFileSync(join(__dirname, '../AGENTS.md'), 'utf8').replace(/\s+/g, ' ');
    expect(agents).toContain('Asil yönetim panelinin menü ucu (`GET /api/panel/pos/menu`) kendi zamanlayıcısıyla yoklanmaz: yalnız değişen menü işaretiyle çekilir');
    expect(agents).toContain('Panel bağlantısı yoksa ya da şubenin kipi `site` ise hiç istek gitmez.');
    // Kod da öyle: menü turu yalnız bağlantı sorusunun turundan, gün açılışından ve fiyat anından başlar
    const zamanlayici = readFileSync(join(__dirname, '../server/jobs.ts'), 'utf8');
    expect(zamanlayici).not.toMatch(/setInterval\([^)]*panelMenu/);
    expect(zamanlayici.match(/onPanelMenuDayOpened\(\)/g)).toHaveLength(1);
    const soru = readFileSync(join(__dirname, '../server/sync/baglanti-dagitim.ts'), 'utf8');
    expect(soru.match(/void panelMenuTuru\(\);/g)).toHaveLength(1);
    expect(readFileSync(join(__dirname, '../server/sync/panel-menu.ts'), 'utf8')).not.toMatch(/setInterval/);
  });
});
