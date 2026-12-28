import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { tr } from '@shared/dil';
import { imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru } from '@shared/kontrol';
import type { PanelMenuDurumu } from '@shared/panel-menu';
import type { OrderDTO } from '@shared/types';
import { type FakeSite, startFakeSite } from './fake-site';
import { type Harness, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Menünün Asil yönetim panelinden alınması, `karma` kipi (docs/03-ENTEGRASYON.md §4e; tasarım lafmaliyet
 * `docs/planlar/kasa-menu-panelden.md` §4, §11.1 K2). Sahte panel panelin menü ucunun sırasını ve gövdelerini taşır
 * (tests/sahte-panel-menu.ts); kasa gerçek imzalı istekle konuşur. Kip `site` iken sıfır istek, kipin öğrenilmesi ve
 * eski panel: tests/panel-menu-kip.test.ts.
 */
const SITE_ANAHTARI = 's'.repeat(48);
const PANEL_ANAHTARI = 'm'.repeat(44);
const UZAKTAN_ANAHTARI = 'u'.repeat(40);
const LATTE = 'mnu-0007';
const ESKI_AD = /(?<![\w./@-])(lafmaliyet|ladmin)(?![\w-]|\.\w)/i;

let h: Harness;
let site: FakeSite;
let panel: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let KURULUM = '';

/** Kasanın saati: her tur bir dakikadan uzun sonra (menü ucuna istekler arası en az 60 sn) */
let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
const yedek = async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261130-0900.db';

/** 10 dakikalık bağlantı sorusu ve ardından menü turu (server/sync/baglanti-dagitim.ts `connectionsTick`'in yaptığı) */
async function tur() {
  await baglanti.pullConnections();
  return pm.panelMenuTuru({ now: saat(), backup: yedek });
}

const urunler = () => client.db.select().from(client.schema.products).all();
const panelUrunu = (extId: string) => urunler().find((p) => p.extSource === 'panel' && p.extId === extId);
const durum = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown>;
const denetim = (action = 'menu.sync') =>
  client.db
    .select()
    .from(client.schema.auditLog)
    .all()
    .filter((a) => a.action === action);
const kart = async () => (await h.ok<{ panelMenu: PanelMenuDurumu }>('mudur', 'GET', '/sync/status')).panelMenu;
/** Ürün, kategori ve denetim kaydı tablolarının dökümü: "hiçbir şey yazılmadı" kanıtı */
const dokum = () => JSON.stringify([urunler(), client.db.select().from(client.schema.categories).all(), client.db.select().from(client.schema.auditLog).all().length]);

beforeAll(async () => {
  site = await startFakeSite(SITE_ANAHTARI);
  panel = sahteMenuPaneli({ anahtar: PANEL_ANAHTARI, kaynak: 'karma', hiz: 100_000 });
  vi.stubGlobal('fetch', panel.fetch);
  h = await startApp({ LAFFOGATO_URL: site.url, LAFFOGATO_SYNC_SECRET: SITE_ANAHTARI });
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: PANEL_ANAHTARI, merkezUrl: 'https://merkez-panel-menu.test', cloudSecret: UZAKTAN_ANAHTARI });
  KURULUM = (await import('../server/sync/merkez')).identity().id;
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  h?.cleanup();
  await site?.close();
});

describe('geçiş dönemi başlar, ilk menü gelir', () => {
  it('kip gün kapalıyken ve yedekten sonra uygulanır; gün kapalıyken menü çekilmez, gün açılınca bir kez', async () => {
    panel.items = [kalem('184', 'Etkinlik bileti', 25000, { sort: 7 }), kalem('207', 'Karaoke saati', 45000, { kdv: 20, service: true, priceMinorL: 60000, rev: 3 })];
    expect(pm.panelMenuKipi()).toBe('site');
    expect(await tur()).toBeNull();
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(durum()).toMatchObject({ kip: 'karma', bekleyen: null, yedek: 'asilpos-menu-kaynagi-oncesi-20261130-0900.db' });
    expect(denetim('menu.kaynak').at(-1)!.message).toMatch(/^Menünün kaynağı değişti: laffogato\.net ve Asil yönetim paneli \(geçiş dönemi\)/);
    // Gün kapalı: işaret değişmiş olsa da menü ucuna istek yok
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(urunler().filter((p) => p.extSource === 'panel')).toHaveLength(0);

    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const r = await pm.onPanelMenuDayOpened({ now: saat() });
    expect(r).toMatchObject({ durum: 'uygulandi', status: 200 });
    expect(panel.menuIstekleri()).toHaveLength(1);
    // İlk istek: şube ve kip sorguda, uygulanan işaret henüz yok, koşulsuz
    expect(panel.menuIstekleri()[0]).toMatchObject({ sorgu: { sube: 'marina', kip: 'karma' }, ifNoneMatch: null, status: 200 });
    expect(panel.menuIstekleri()[0]!.sorgu).not.toHaveProperty('uygulanan');
  });

  it("yeni ürün 'panel' kaynağıyla oluşur: ad, kuruş fiyat, L, KDV, hizmet, kategori; site kimliği boş, satışta", () => {
    const bilet = panelUrunu('184')!;
    const karaoke = panelUrunu('207')!;
    expect(bilet).toMatchObject({ name: 'Etkinlik bileti', price: 25000, priceL: null, kdvRate: 10, isService: false, sort: 7, active: true, hidden: false, extRev: 1, siteMenuId: null, extRemovedAt: null });
    expect(karaoke).toMatchObject({ name: 'Karaoke saati', price: 45000, priceL: 60000, kdvRate: 20, isService: true, extRev: 3, siteMenuId: null });
    const kategori = client.db.select().from(client.schema.categories).where(eq(client.schema.categories.id, bilet.categoryId)).get()!;
    expect(kategori).toMatchObject({ name: 'Etkinlik', sort: 40, extSource: 'panel', extKey: 'pc-14', customizable: false });
    expect(karaoke.categoryId).toBe(kategori.id);
    // Seçenek grubu bağlanmaz: sitenin süt, şurup, shot grupları yalnız site kategorisinde
    expect(client.db.select().from(client.schema.productOptionGroups).where(eq(client.schema.productOptionGroups.productId, bilet.id)).all()).toEqual([]);
    const kayit = denetim().at(-1)!;
    expect(kayit.message).toBe('Menü Asil yönetim panelinden eşitlendi: 2 değişiklik (2 yeni)');
    expect(kayit.data).toMatchObject({ kaynak: 'panel', isaret: panel.isaret() });
  });

  it('durum kartı: "Asil yönetim panelinden: N ürün" için sayı, kip, son eşitleme; görünen metinde eski ad yok', async () => {
    const k = await kart();
    expect(k).toMatchObject({ bagli: true, site: true, kip: 'karma', istenen: 'karma', bekleyen: null, urun: 2, kaldirilan: 0, lastError: null });
    expect(k.lastSuccessAt).toBeGreaterThan(0);
    const page = turkceKaynak('src/pages/admin/IntegrationAdmin.tsx');
    expect(page).toContain('Asil yönetim panelinden: {m.urun} ürün');
    expect(page).toContain('Menünün kaynağı: {menuKaynagiMetni(m.kip, m.site, dil)}');
    // Bağlıyken; bağlantısı kalkmış `panel`deki kasada da (kart sorunu söyler)
    expect(page).toContain("{(s.panelMenu?.bagli || s.panelMenu?.kip === 'panel') && <PanelMenuCard m={s.panelMenu} canSync={canSync} />}");
    const { menuKaynagiMetni } = await import('@shared/panel-menu');
    for (const kip of ['site', 'karma', 'panel'] as const) for (const s of [true, false]) expect(menuKaynagiMetni(kip, s)).not.toMatch(ESKI_AD);
    expect(page.slice(page.indexOf('function PanelMenuCard'), page.indexOf('function KaraokeStatus'))).not.toMatch(ESKI_AD);
  });
});

describe('işaret, koşullu istek ve kasanın raporu', () => {
  it('aynı işaret ikinci kez çekilmez; işaret değişince koşullu çekilir ve kasa uyguladığını bildirir', async () => {
    const ilk = panel.isaret();
    expect(durum()).toMatchObject({ uygulanan: ilk, gorulen: ilk, isaret: ilk });
    // Türkiye kasası: oran izi kayda yazılmaz (KP-6a; yalnız profilin oranları Türkiye'ninkinden farklıysa)
    expect(durum()).not.toHaveProperty('vergi');
    const once = panel.menuIstekleri().length;
    expect(await tur()).toBeNull();
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(once);

    panel.degistir((p) => (p.items = [...p.items, kalem('301', 'Limonata', 9000)]));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    const istek = panel.menuIstekleri().at(-1)!;
    // Kasanın raporu sorguda (panel şubenin satırına yazar), koşul başlıkta
    expect(istek).toMatchObject({ sorgu: { sube: 'marina', uygulanan: ilk, kip: 'karma' }, ifNoneMatch: `"${ilk}"`, status: 200 });
    expect(panel.raporlar.at(-1)).toEqual({ uygulanan: ilk, kip: 'karma' });
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), gorulen: panel.isaret() });
    expect(panelUrunu('301')).toMatchObject({ name: 'Limonata', price: 9000 });
  });

  it("kasa yeniden başlayınca bir kez koşullu sorar: 304'te hiçbir şey yazılmaz", async () => {
    pm.resetPanelMenu();
    const once = dokum();
    const istekler = panel.menuIstekleri().length;
    expect(await tur()).toMatchObject({ durum: 'degismedi', status: 304 });
    expect(panel.menuIstekleri()).toHaveLength(istekler + 1);
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: `"${panel.isaret()}"`, status: 304 });
    expect(panel.raporlar.at(-1)).toEqual({ uygulanan: panel.isaret(), kip: 'karma' });
    // Ürün, kategori ve denetim kaydı aynı: 304 hiçbir satırı yazmaz
    expect(dokum()).toBe(once);
    // Süreç başına bir kez: sonraki turlar sormaz
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler + 1);
  });

  it('gün açılınca bir kez; istekler arası en az 60 sn', async () => {
    // Kasa yeniden başladı ve sordu; gün açılışı son istekten 60 sn geçmeden gelirse istek gitmez, sonraki turda gider
    pm.resetPanelMenu();
    expect(await tur()).toMatchObject({ status: 304 });
    const istekler = panel.menuIstekleri().length;
    expect(await pm.onPanelMenuDayOpened({ now: saatMs + 5_000 })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    expect(await tur()).toMatchObject({ status: 304 });
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler + 1);
  });
});

describe('değişiklikler', () => {
  it('fiyat, ad ve KDV değişimi uygulanır; yalnız değişen ürün yazılır; kasanın alanlarına dokunulmaz', async () => {
    const { db, schema } = client;
    const limonata = panelUrunu('301')!;
    const bar = db.select().from(schema.stations).all()[0]!;
    // Kasanın alanları: Tükendi, Gizle, kısa ad, renk, istasyon, sıra, porsiyon
    db.update(schema.products).set({ active: false, hidden: true, shortName: 'LMN', color: '#112233', stationId: bar.id, sort: 77, portionsLeft: 4, favorite: true }).where(eq(schema.products.id, limonata.id)).run();
    const bilet = panelUrunu('184')!;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '301' ? kalem('301', 'Ev limonatası', 9500, { rev: 2, kdv: 20, sort: 1 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('301')).toMatchObject({
      id: limonata.id,
      name: 'Ev limonatası',
      price: 9500,
      kdvRate: 20,
      extRev: 2,
      // Kasanın alanları olduğu gibi; sıra yalnız ürün ilk gelirken panelin
      active: false,
      hidden: true,
      shortName: 'LMN',
      color: '#112233',
      stationId: bar.id,
      sort: 77,
      portionsLeft: 4,
      favorite: true,
    });
    // Değişmeyen ürünün satırı hiç yazılmadı
    expect(panelUrunu('184')!.updatedAt).toBe(bilet.updatedAt);
    const kayit = denetim().at(-1)!;
    expect(kayit.message).toMatch(/^Menü Asil yönetim panelinden eşitlendi: 3 değişiklik \(1 fiyat, 1 ad, 1 KDV\); fiyat: Ev limonatası ₺90,00 → ₺95,00$/);
    db.update(schema.products).set({ active: true, hidden: false, portionsLeft: null }).where(eq(schema.products.id, limonata.id)).run();
  });

  it('onMenu false: ürün silinmez, ext_removed_at yazılır, Tükendi değişmez; geri gelince işaret kalkar', async () => {
    const once = panelUrunu('184')!;
    const sayi = urunler().length;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '184' ? { ...(i as object), onMenu: false } : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    const kaldirilan = panelUrunu('184')!;
    expect(urunler()).toHaveLength(sayi);
    expect(kaldirilan.extRemovedAt).toBeGreaterThan(0);
    expect(kaldirilan).toMatchObject({ id: once.id, active: true, hidden: false, price: once.price });
    expect(denetim().at(-1)!.message).toBe('Menü Asil yönetim panelinden eşitlendi: 1 değişiklik (1 menüden kaldırıldı)');
    expect(await kart()).toMatchObject({ urun: 2, kaldirilan: 1 });

    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '184' ? { ...(i as object), onMenu: true } : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('184')).toMatchObject({ id: once.id, extRemovedAt: null });
    expect(denetim().at(-1)!.message).toBe('Menü Asil yönetim panelinden eşitlendi: 1 değişiklik (1 yeniden menüde)');
    expect(await kart()).toMatchObject({ urun: 3, kaldirilan: 0 });
  });

  it('listeden düşen ürün ilk çekimde kaldırılmaz, ikinci çekimde de yoksa kaldırılır; satır silinmez, dönünce işaret kalkar', async () => {
    const karaoke = panelUrunu('207')!;
    const sayi = urunler().length;
    const onceki = panel.isaret();
    const duser = panel.items.find((i) => (i as { id: string }).id === '207')!;
    panel.degistir((p) => (p.items = p.items.filter((i) => (i as { id: string }).id !== '207')));
    // Birinci çekim: ürün yerinde; işaret uygulanmış sayılmaz (kaldırma adayı var)
    expect(await tur()).toMatchObject({ status: 200 });
    expect(panelUrunu('207')).toMatchObject({ id: karaoke.id, extRemovedAt: null });
    expect(durum()).toMatchObject({ uygulanan: onceki, eksik: ['207'] });
    // İkinci çekim (sonraki bağlantı sorusunda, aynı işaret): hâlâ yok, kaldırılır
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panel.menuIstekleri().at(-1)).toMatchObject({ ifNoneMatch: `"${onceki}"`, status: 200 });
    expect(panelUrunu('207')!.extRemovedAt).toBeGreaterThan(0);
    expect(urunler()).toHaveLength(sayi);
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), eksik: [] });
    expect(denetim().at(-1)!.data).toMatchObject({ changes: [{ kind: 'kaldirildi', extId: '207', detail: 'Asil yönetim panelinin listesinde artık yok' }] });
    // Artık sorulmaz
    expect(await tur()).toBeNull();

    panel.degistir((p) => (p.items = [...p.items, duser]));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('207')).toMatchObject({ id: karaoke.id, extRemovedAt: null });
  });

  it('tamamlanmayan liste (emniyet sınırı) sayfa sayfa alınır; hiçbir ürün eksik yazılmaz', async () => {
    const istekler = panel.menuIstekleri().length;
    panel.sayfa = 2;
    panel.degistir((p) => (p.items = [...p.items, kalem('302', 'Soda', 4000), kalem('303', 'Su', 2000)]));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    panel.sayfa = 2000;
    const yeni = panel.menuIstekleri().slice(istekler);
    expect(yeni.length).toBeGreaterThan(1);
    // Devam sayfası `after` ile ve koşulsuz
    expect(yeni[1]).toMatchObject({ sorgu: { after: expect.stringMatching(/^\d+$/) }, ifNoneMatch: null, status: 200 });
    expect(panelUrunu('302')).toMatchObject({ name: 'Soda', price: 4000 });
    expect(panelUrunu('303')).toMatchObject({ name: 'Su', price: 2000 });
    for (const id of ['184', '207', '301']) expect(panelUrunu(id)!.extRemovedAt).toBeNull();
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), eksik: [] });
  });
});

describe('görsel (panel 0.61.0: imageBase ve image)', () => {
  const GORSEL = 'https://laffogato.net/menu/studio/latte.webp';
  const gorselli = (id: string, image: unknown, rev: number) =>
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === id ? { ...(i as object), image, rev } : i))));
  const resim = (id: string) => panelUrunu(id)!.image;

  it('imageBase yokken (eski panel) görsel okunmaz, kasadaki görsele dokunulmaz', async () => {
    const { db, schema } = client;
    const bilet = panelUrunu('184')!;
    db.update(schema.products).set({ image: 'https://laffogato.net/eski.webp' }).where(eq(schema.products.id, bilet.id)).run();
    panel.imageBase = null;
    gorselli('184', null, 40);
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('184')).toMatchObject({ extRev: 40, image: 'https://laffogato.net/eski.webp' });
  });

  it('imageBase varken görsel yazılır (değişiklik listesine girmeden); kök dışı adres görselsiz sayılır, kalem atlanmaz; null kaldırır', async () => {
    panel.imageBase = 'https://laffogato.net/';
    const kayit = denetim().length;
    gorselli('184', GORSEL, 41);
    const r = await tur();
    expect(r).toMatchObject({ durum: 'uygulandi', atlanan: [] });
    expect(resim('184')).toBe(GORSEL);
    expect(denetim().slice(kayit).flatMap((a) => (a.data as { changes?: { kind: string }[] } | null)?.changes ?? [])).toEqual([]);

    // Aynı görsel: ürün yeniden yazılmaz
    const once = panelUrunu('184')!.updatedAt;
    panel.degistir(() => undefined);
    await tur();
    expect(panelUrunu('184')!.updatedAt).toBe(once);

    gorselli('184', 'https://baska.example/latte.webp', 42);
    expect(await tur()).toMatchObject({ durum: 'uygulandi', atlanan: [] });
    expect(panelUrunu('184')).toMatchObject({ extRev: 42, image: null });

    gorselli('184', `${GORSEL}?v=${'a'.repeat(300)}`, 43);
    await tur();
    expect(resim('184')).toBeNull();

    gorselli('184', GORSEL, 44);
    await tur();
    expect(resim('184')).toBe(GORSEL);
    gorselli('184', null, 45);
    await tur();
    expect(resim('184')).toBeNull();
  });

  it('yeni panel ürünü görseliyle açılır; bozuk imageBase görseli okutmaz', async () => {
    panel.degistir((p) => (p.items = [...p.items, { ...kalem('390', 'Kurabiye', 6000), image: 'https://laffogato.net/menu/studio/kurabiye.webp' }]));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(resim('390')).toBe('https://laffogato.net/menu/studio/kurabiye.webp');

    for (const [n, bozuk] of ['http://laffogato.net/', 'https://laffogato.net', 'https://laffogato.net/?x=1', 42].entries()) {
      panel.imageBase = bozuk;
      gorselli('390', null, 50 + n);
      await tur();
      expect(resim('390'), String(bozuk)).toBe('https://laffogato.net/menu/studio/kurabiye.webp');
    }
    panel.imageBase = null;
  });
});

describe('bozuk ya da eksik kalem', () => {
  it('bozuk kalem atlanır, kalanlar yazılır; sıfır ya da eksi fiyat ve geçersiz KDV asla yazılmaz', async () => {
    const limonata = panelUrunu('301')!;
    const saglam = panel.items;
    const iyi = { ...kalem('310', 'Ayran', 5000), bilinmeyenAlan: { ic: 'ice' }, maliyet: 1234 };
    const { siteMenuId: _yok, ...siteKimliksiz } = kalem('316', 'Site kimliği alanı yok', 5000);
    const { name: _ad, ...adsiz } = kalem('317', 'x', 5000);
    panel.degistir((p) => {
      p.items = [
        ...saglam.filter((i) => (i as { id: string }).id !== '301'),
        // Var olan ürünün kalemi bozuk geldi: ürün olduğu gibi kalır, "listeden düştü" de sayılmaz
        kalem('301', 'Ev limonatası', 0, { rev: 9 }),
        iyi,
        kalem('311', 'Sıfır fiyat', 0),
        kalem('312', 'Eksi fiyat', -500),
        kalem('313', 'Kesirli fiyat', 49.9),
        kalem('314', 'Eski KDV', 5000, { kdv: 18 }),
        kalem('315', 'Kategorisi yok', 5000, { category: 'pc-999' }),
        siteKimliksiz,
        adsiz,
        kalem('318', 'Eksi L', 5000, { priceMinorL: -1 }),
        { ...kalem('319', 'Menüde bilgisi yok', 5000), onMenu: 'evet' },
        { ...kalem('320', 'Metin fiyat', 5000), priceMinor: '5000' },
        'kalem değil',
        null,
        { ...kalem('321', 'Sürümü yok', 5000), rev: undefined },
      ];
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const r = await tur();
    expect(r).toMatchObject({ durum: 'uygulandi' });
    expect(r!.atlanan).toHaveLength(14);
    // Atlanan her kalem günlüğe düşer
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith('[panel menü] kalem atlandı')).length).toBe(14);
    warn.mockRestore();

    expect(panelUrunu('310')).toMatchObject({ name: 'Ayran', price: 5000, kdvRate: 10 });
    for (const id of ['311', '312', '313', '314', '315', '316', '317', '318', '319', '320', '321']) expect(panelUrunu(id), id).toBeUndefined();
    expect(urunler().filter((p) => p.price <= 0 || !Number.isInteger(p.price))).toEqual([]);
    expect(urunler().filter((p) => p.extSource === 'panel' && ![0, 1, 10, 20].includes(p.kdvRate))).toEqual([]);
    // Bozuk gelen var olan ürün: fiyatı, sürümü ve menüdeki yeri aynı
    expect(panelUrunu('301')).toMatchObject({ price: limonata.price, extRev: limonata.extRev, extRemovedAt: null, updatedAt: limonata.updatedAt });
    // Kimliği okunamayan kalem varken hiçbir ürün kaldırma adayı olmaz
    expect(durum()).toMatchObject({ eksik: [] });
    const k = await kart();
    expect(k.lastError).toBeNull();
    expect(k.uyari).toMatch(/^14 kalem eksik ya da bozuk geldi, atlandı \(Ev limonatası: fiyatı geçersiz \(0\); /);
    expect(k.uyari).not.toMatch(ESKI_AD);

    // Panel düzeltince uyarı kalkar
    panel.degistir((p) => (p.items = [...saglam, kalem('310', 'Ayran', 5000)]));
    expect(await tur()).toMatchObject({ status: 200 });
    expect((await kart()).uyari).toBeNull();
  });

  it('zarf tanınmıyorsa (sürüm, başka şube, bozuk gövde) hiçbir şey uygulanmaz, hata insan diliyle yazılır', async () => {
    const once = dokum();
    panel.degistir((p) => (p.items = [...p.items, kalem('330', 'Uygulanmamalı', 7000)]));
    panel.version = 2;
    expect(await tur()).toMatchObject({ durum: 'hata' });
    expect((await kart()).lastError).toBe('Asil yönetim panelinin menü yanıtı tanınmayan biçimde (sürüm 2); menü uygulanmadı. AsilPOS güncellenince alınır');
    panel.version = 1;
    panel.yanitSubesi = 'tuzla';
    expect(await tur()).toMatchObject({ durum: 'hata' });
    expect((await kart()).lastError).toBe('Asil yönetim paneli başka şubenin menüsünü gönderdi (tuzla); bu kasanın şubesi marina. Menü uygulanmadı');
    panel.yanitSubesi = null;
    panel.zorla = { status: 200, body: { version: 1, kaynak: 'karma', isaret: 'bozuk', categories: [], items: [] } };
    expect(await tur()).toMatchObject({ durum: 'hata' });
    expect((await kart()).lastError).toBe('Asil yönetim panelinin menü yanıtı beklenen biçimde değil; menü uygulanmadı, kasa son menüyle sürüyor');
    panel.zorla = null;
    expect(dokum()).toBe(once);
    expect(panelUrunu('330')).toBeUndefined();
    // Panel düzelince aynı işaret uygulanır
    panel.items = panel.items.filter((i) => (i as { id: string }).id !== '330');
    expect(await tur()).toMatchObject({ status: 200 });
    expect((await kart()).lastError).toBeNull();
  });
});

describe('hata kodları: kasa son menüyle sürer, satış durmaz', () => {
  /** Panel menüyü veremezken satış: adisyon açılır, panelden gelen ürün eklenir, ödeme alınır */
  async function satisYap() {
    const urun = panelUrunu('310')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 1 }] });
    expect(dolu.total).toBe(urun.price);
    const nakit = h.boot.paymentMethods.find((m) => m.name === 'Nakit')!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: dolu.total - dolu.paid });
  }

  /** Panelde bekleyen bir değişiklik varken hata: ürünler aynı kalır, kip aynı kalır, kart hatayı söyler */
  async function hataliTur(beklenen: number, mesaj: RegExp | string) {
    const once = dokum();
    const r = await tur();
    expect(r).toMatchObject({ durum: 'hata', status: beklenen });
    expect(dokum()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('karma');
    const k = await kart();
    if (typeof mesaj === 'string') expect(k.lastError).toBe(mesaj);
    else expect(k.lastError).toMatch(mesaj);
    expect(k.lastError).not.toMatch(ESKI_AD);
    await satisYap();
  }

  it('401, 409, 503, 500 ve 400: insan diliyle durum kartında; ürünler ve kip aynı', async () => {
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 5500, { rev: 2 }) : i))));
    const dogru = panel.anahtar;

    // 401: panel bu şube için başka anahtar bekliyor (bağlantı sorusu da reddedilir; menü ucu eldeki işaretle sorulur)
    pm.resetPanelMenu();
    panel.anahtar = 'x'.repeat(44);
    await hataliTur(401, 'Asil yönetim paneli kasanın anahtarını kabul etmedi; menü alınamadı. Yönetim › Bağlantı bilgileri’nde panel anahtarını ve kasa bilgisayarının saatini denetleyin');
    panel.anahtar = dogru;

    // 409: anahtar başka şubenin
    panel.sube = 'tuzla';
    await hataliTur(409, 'Asil yönetim paneli bu kasayı başka şubenin kasası olarak tanıyor (kasa: marina, panel: tuzla); menü uygulanmadı. Bağlantı bilgileri’ndeki panel anahtarı bu şubenin olmalı');
    panel.sube = 'marina';

    // 503 not_configured: bu panel kasayı az önce kabul ediyordu, anahtar eksikliği kesin bilinemez: iki olasılık da söylenir
    panel.anahtar = null;
    await hataliTur(503, 'Asil yönetim paneli şu an yanıt veremiyor ya da bu kasanın anahtarı panelden kaldırıldı; kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak');
    // Kasayı hiç kabul etmemiş panel: kurulum eksik, ne eksik olduğu söylenir
    (await import('../server/lib/panel-durumu')).resetPanelDurumu();
    await hataliTur(503, 'Asil yönetim panelinde bu şubenin kasa anahtarı tanımlı değil; menü alınamadı, kasa son menüyle sürüyor');
    panel.anahtar = dogru;

    panel.zorla = { status: 500, body: { error: 'server_error' } };
    await hataliTur(500, 'Asil yönetim paneli şu an yanıt vermiyor (HTTP 500); kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak');

    // Yanıt süresi doldu: sorun internet değil, panel yanıt vermiyor; "internet gelince" denmez
    panel.zorla = null;
    panel.sustu = true;
    const suskun = await tur();
    expect(suskun).toMatchObject({ durum: 'hata' });
    expect((await kart()).lastError).toBe('Asil yönetim paneli şu an yanıt vermiyor; kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak');
    await satisYap();
    // Listenin ilk sayfası geldi, devamı süresinde gelmedi: söz aynı, yarım liste uygulanmaz
    const islenen = durum()!.uygulanan;
    const sayfa = panel.sayfa;
    Object.assign(panel, { sustu: 'devam', sayfa: 2 });
    expect(await tur()).toMatchObject({ durum: 'hata' });
    expect((await kart()).lastError).toBe('Asil yönetim paneli şu an yanıt vermiyor; kasa son menüyle sürüyor, panel açılınca menü yeniden alınacak');
    expect(durum()!.uygulanan).toEqual(islenen);
    Object.assign(panel, { sustu: false, sayfa });

    // 400: aynı işaret için yeniden denenmez
    panel.zorla = { status: 400, body: { error: 'invalid', field: 'kip' } };
    await hataliTur(400, 'Asil yönetim paneli menü isteğini kabul etmedi (alan: kip); kasa son menüyle sürüyor. AsilPOS güncel değilse güncelleyin');
    const istekler = panel.menuIstekleri().length;
    expect(await tur()).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    panel.zorla = null;

    // Panel düzelince (işaret ilerler) bekleyen değişiklik gelir, hata kalkar
    panel.degistir(() => undefined);
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('310')).toMatchObject({ price: 5500, extRev: 2 });
    expect((await kart()).lastError).toBeNull();
  });

  it('429: süre kadar beklenir (Retry-After), sonra yeniden istenir', async () => {
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 6000, { rev: 3 }) : i))));
    panel.hiz = 0;
    const once = dokum();
    expect(await tur()).toMatchObject({ durum: 'hata', status: 429 });
    panel.hiz = 100_000;
    expect(dokum()).toBe(once);
    expect((await kart()).lastError).toBe('Asil yönetim paneli çok sık soruldu; menü 60 saniye sonra yeniden istenecek, kasa son menüyle sürüyor');
    // Süre dolmadan istek gitmez
    const istekler = panel.menuIstekleri().length;
    expect(pm.panelMenuGerekli(saatMs + 30_000)).toBeNull();
    await baglanti.pullConnections();
    expect(await pm.panelMenuTuru({ now: saatMs + 30_000 })).toBeNull();
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    // Süre dolunca
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('310')).toMatchObject({ price: 6000 });
    expect((await kart()).lastError).toBeNull();
  });

  it('404 (uç yok): kip aynı kalır, hata sayılmaz, bir saat yeniden denenmez', async () => {
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 6500, { rev: 4 }) : i))));
    panel.menuUcu = false;
    const once = dokum();
    expect(await tur()).toMatchObject({ durum: 'hata', status: 404 });
    expect(dokum()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('karma');
    const k = await kart();
    expect(k).toMatchObject({ kip: 'karma', lastError: null, not: 'Asil yönetim paneli menü göndermiyor (panel eski sürümde ya da menü ucu kapalı); kasa son menüyle sürüyor' });
    const istekler = panel.menuIstekleri().length;
    // Sonraki bağlantı soruları (10 dk arayla) menü ucuna gitmez
    for (let i = 0; i < 4; i++) {
      await baglanti.pullConnections();
      expect(await pm.panelMenuTuru({ now: (saatMs += 10 * 60_000) })).toBeNull();
    }
    expect(panel.menuIstekleri()).toHaveLength(istekler);
    await satisYap();
    // Bir saat sonra bir kez daha; uç geri geldiyse menü alınır
    panel.menuUcu = true;
    saatMs += 30 * 60_000;
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('310')).toMatchObject({ price: 6500 });
    expect((await kart()).not).toBeNull();
  });

  it('internet yok: hata kartta, satış sürer; internet gelince menü alınır', async () => {
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 7000, { rev: 5 }) : i))));
    await baglanti.pullConnections();
    panel.ag = true;
    const once = dokum();
    expect(await pm.panelMenuTuru({ now: saat() })).toMatchObject({ durum: 'hata' });
    expect(dokum()).toBe(once);
    expect((await kart()).lastError).toBe('Asil yönetim paneline ulaşılamadı; kasa son menüyle sürüyor, internet gelince yeniden alınacak');
    await satisYap();
    panel.ag = false;
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('310')).toMatchObject({ price: 7000 });
  });
});

describe('yarıda kesilen yazım ve açık adisyon', () => {
  it('yazım yarıda kesilirse hiçbir satır kalmaz: eski menü ve eski işaret durur, sonraki turda uygulanır', async () => {
    const { Effects } = await import('../server/lib/effects');
    const onceki = panel.isaret();
    const once = dokum();
    panel.degistir((p) => (p.items = [...p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 7500, { rev: 6 }) : i)), kalem('340', 'Yarım kalan', 3000)]));
    // Ürünler yazıldıktan sonra, aynı işlemin içinde hata: bütün işlem geri alınır
    const audit = vi.spyOn(Effects.prototype, 'audit').mockImplementationOnce(() => {
      throw new Error('disk dolu');
    });
    const hataGunlugu = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await tur()).toMatchObject({ durum: 'hata' });
    audit.mockRestore();
    hataGunlugu.mockRestore();
    expect(dokum()).toBe(once);
    expect(panelUrunu('340')).toBeUndefined();
    expect(panelUrunu('310')).toMatchObject({ price: 7000, extRev: 5 });
    expect(durum()).toMatchObject({ uygulanan: onceki });
    expect((await kart()).lastError).toBe('Menü kasaya yazılamadı; eski menü olduğu gibi duruyor, sonraki soruda yeniden denenecek');

    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('340')).toMatchObject({ price: 3000 });
    expect(panelUrunu('310')).toMatchObject({ price: 7500, extRev: 6 });
    expect(durum()).toMatchObject({ uygulanan: panel.isaret(), lastError: null });
  });

  it('açık adisyondaki satır eklendiği fiyat ve KDV ile kalır; yeni satır yeni fiyatla', async () => {
    const { db, schema } = client;
    const ayran = panelUrunu('310')!;
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const acik = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ayran.id, qty: 2 }] });
    expect(acik.total).toBe(15000);
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '310' ? kalem('310', 'Ayran', 9900, { rev: 7, kdv: 20 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('310')).toMatchObject({ price: 9900, kdvRate: 20 });
    const satirlar = db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)).all();
    expect(satirlar).toMatchObject([{ productId: ayran.id, unitPrice: 7500, kdvRate: 10, qty: 2 }]);
    expect((await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`)).total).toBe(15000);
    // Aynı adisyona şimdi eklenen satır yeni fiyatla ve yeni KDV ile
    const sonra = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ayran.id, qty: 1 }] });
    expect(sonra.total).toBe(15000 + 9900);
    expect(db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, o.id)).all().map((i) => [i.unitPrice, i.kdvRate])).toEqual([
      [7500, 10],
      [9900, 20],
    ]);
  });
});

describe('iki kaynak: aynı ürün iki kez oluşmaz, site eşitlemesi bozulmaz', () => {
  const siteUrunu = (id: string) => urunler().filter((p) => p.siteMenuId === id);

  /** Sitede yeni kalem (herkese açık menüde ve imzalı okumada) */
  function sitedeAc(id: string, name: string) {
    const item = { ...site.menu.categories.find((c) => c.key === 'espresso')!.items[0]!, id, name };
    site.menu = { ...site.menu, categories: site.menu.categories.map((c) => (c.key === 'espresso' ? { ...c, items: [...c.items, item] } : c)) };
    site.panelExtra.push({ id, isActive: true, priceMinor: item.priceMinor, priceMinorL: 0 });
    return item;
  }

  it('sitede de panelde de olan ürün: panel eşitlemesi ürün açmaz, siteden gelen ürüne dokunmaz', async () => {
    const latte = siteUrunu(LATTE)[0]!;
    expect(latte.extSource).toBe('laffogato');
    const sayi = urunler().length;
    // Panelin listesinde aynı kalem siteye bağlı, adı ve fiyatı başka
    panel.degistir((p) => (p.items = [...p.items, kalem('500', 'Latte (panel)', latte.price + 700, { siteMenuId: LATTE, category: 'pc-14' })]));
    expect(await tur()).toMatchObject({ status: 200 });
    expect(urunler()).toHaveLength(sayi);
    expect(panelUrunu('500')).toBeUndefined();
    expect(siteUrunu(LATTE)).toHaveLength(1);
    expect(siteUrunu(LATTE)[0]).toMatchObject({ id: latte.id, extSource: 'laffogato', extId: LATTE, name: latte.name, price: latte.price, extRev: null, extRemovedAt: null, updatedAt: latte.updatedAt });
  });

  it('siteye bağlı kalem kasada yokken panelden gelirse açılmaz; ürünü site eşitlemesi açar, tek ürün olur', async () => {
    const { runMenuSync } = await import('../server/sync/menu-sync');
    panel.degistir((p) => (p.items = [...p.items, kalem('501', 'Fıstıklı Latte', 21000, { siteMenuId: 'mnu-9001' })]));
    expect(await tur()).toMatchObject({ status: 200 });
    expect(panelUrunu('501')).toBeUndefined();
    expect(siteUrunu('mnu-9001')).toHaveLength(0);

    sitedeAc('mnu-9001', 'Fıstıklı Latte');
    const r = await runMenuSync({ apply: true, force: true });
    expect(r.result?.created).toBe(1);
    expect(siteUrunu('mnu-9001')).toMatchObject([{ extSource: 'laffogato', extId: 'mnu-9001', name: 'Fıstıklı Latte' }]);
    // Panel eşitlemesi sonra da ikizini açmaz, siteden gelene dokunmaz
    const stamp = siteUrunu('mnu-9001')[0]!.updatedAt;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '501' ? kalem('501', 'Fıstıklı Latte', 23000, { siteMenuId: 'mnu-9001', rev: 2 }) : i))));
    expect(await tur()).toMatchObject({ status: 200 });
    expect(urunler().filter((p) => p.name === 'Fıstıklı Latte')).toHaveLength(1);
    expect(siteUrunu('mnu-9001')[0]).toMatchObject({ extSource: 'laffogato', updatedAt: stamp });
  });

  it('aynı adla iki kaynak: adla birleştirilmez, her kaynak yalnız kendi ürününü yönetir', async () => {
    const { runMenuSync } = await import('../server/sync/menu-sync');
    const latte = siteUrunu(LATTE)[0]!;
    panel.degistir((p) => (p.items = [...p.items, kalem('502', 'Latte', 11100)]));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    const ikisi = urunler().filter((p) => p.name === 'Latte');
    expect(ikisi.map((p) => p.extSource).sort()).toEqual(['laffogato', 'panel']);
    expect(panelUrunu('502')).toMatchObject({ name: 'Latte', price: 11100, siteMenuId: null });
    expect(siteUrunu(LATTE)[0]).toMatchObject({ id: latte.id, price: latte.price, updatedAt: latte.updatedAt });

    // Site kendi ürününün fiyatını değiştirir: yalnız siteden gelen ürün değişir
    site.panelPrices.set(LATTE, { priceMinor: latte.price + 300, priceMinorL: (latte.priceL ?? 0) + 300 });
    const panelStamp = panelUrunu('502')!.updatedAt;
    await runMenuSync({ apply: true, force: true });
    expect(siteUrunu(LATTE)[0]).toMatchObject({ id: latte.id, price: latte.price + 300 });
    expect(panelUrunu('502')).toMatchObject({ price: 11100, updatedAt: panelStamp });

    // Panel kendi ürününün fiyatını değiştirir: yalnız panelden gelen ürün değişir
    const siteStamp = siteUrunu(LATTE)[0]!.updatedAt;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '502' ? kalem('502', 'Latte', 11500, { rev: 2 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('502')).toMatchObject({ price: 11500 });
    expect(siteUrunu(LATTE)[0]).toMatchObject({ price: latte.price + 300, updatedAt: siteStamp });
    expect(urunler().filter((p) => p.name === 'Latte')).toHaveLength(2);
  });

  it('kasadaki panel ürünü sonradan siteye bağlanırsa site kimliği yazılır: site eşitlemesi ikizini açmaz', async () => {
    const { runMenuSync } = await import('../server/sync/menu-sync');
    const soda = panelUrunu('302')!;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '302' ? kalem('302', 'Soda', 4200, { siteMenuId: 'mnu-9100', rev: 2 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('302')).toMatchObject({ id: soda.id, extSource: 'panel', siteMenuId: 'mnu-9100', price: 4200, extRemovedAt: null });

    sitedeAc('mnu-9100', 'Soda');
    const sayi = urunler().length;
    const r = await runMenuSync({ apply: true, force: true });
    expect(r.result?.created).toBe(0);
    expect(urunler()).toHaveLength(sayi);
    expect(siteUrunu('mnu-9100')).toMatchObject([{ id: soda.id, extSource: 'panel', price: 4200 }]);
  });

  it('site kimliğini siteden gelen bir ürün zaten taşıyorsa panel ürünü yerini ona bırakır (menüden kaldırılır), site ürününe dokunulmaz', async () => {
    const su = panelUrunu('303')!;
    const latte = siteUrunu(LATTE)[0]!;
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '303' ? kalem('303', 'Su', 2000, { siteMenuId: LATTE, rev: 2 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    const sonra = panelUrunu('303')!;
    expect(sonra).toMatchObject({ id: su.id, siteMenuId: null, price: su.price, extRev: su.extRev });
    expect(sonra.extRemovedAt).toBeGreaterThan(0);
    expect(siteUrunu(LATTE)).toMatchObject([{ id: latte.id, extSource: 'laffogato', price: latte.price, updatedAt: latte.updatedAt }]);
  });
});

describe("'panel' kaynaklı ürün kasada ve Uzaktan'da düzenlenmez; Tükendi ve Gizle kasanın", () => {
  let seq = 0;
  /** Bulutun kuyruğa koyduğu gibi imzalı komut (tests/kontrol-kasa-urun.test.ts) */
  function komut(tur: KomutTuru, veri: unknown): KomutKaydi {
    const d = komutDogrula(tur, veri);
    if (!d.ok) throw new Error(d.hata);
    const base = { id: `k_panel${String(++seq).padStart(4, '0')}abcdefghijk`, tur: d.tur, veri: d.veri, at: Date.now(), kim: 'sahip@laffogato.test', kurulum: KURULUM, rol: 'sahip' as const };
    return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', UZAKTAN_ANAHTARI).update(imzaMetni(base)).digest('base64url') };
  }
  async function uygula(...komutlar: KomutKaydi[]): Promise<KomutSonucu[]> {
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    await kontrolYaniti({ durumIste: false, komutlar });
    const { getSyncState } = await import('../server/lib/settings');
    const list = getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? [];
    return komutlar.map((c) => list.find((s) => s.id === c.id)!);
  }
  const PANELIN = "Bu ürün Asil yönetim panelinden geliyor: ad, fiyat, boy, KDV ve kategori Asil yönetim panelinde (Ürünler) değişir. AsilPOS'ta yalnız kasa alanları düzenlenir";

  it('ad, fiyat, boy, KDV, kategori, hizmet, görsel ve kaldırma 409 synced_field; ürün değişmez', async () => {
    const bilet = panelUrunu('184')!;
    const baska = client.db.select().from(client.schema.categories).all().find((c) => c.id !== bilet.categoryId)!;
    for (const govde of [{ name: 'Başka ad' }, { price: 100 }, { priceL: 200 }, { kdvRate: 20 }, { categoryId: baska.id }]) {
      const r = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${bilet.id}`, govde);
      expect([r.status, r.json.code, r.json.error], JSON.stringify(govde)).toEqual([409, 'synced_field', PANELIN]);
    }
    const hizmet = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${bilet.id}`, { isService: true });
    expect([hizmet.status, hizmet.json.code]).toEqual([409, 'synced_field']);
    const gorsel = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${bilet.id}`, { image: 'https://ornek.test/a.webp' });
    expect([gorsel.status, gorsel.json.code, gorsel.json.error]).toEqual([409, 'synced_field', 'Bu ürünün görseli Asil yönetim panelinden gelir: Asil yönetim panelinde (Ürünler) değiştirin. Kasada görsel yalnız kasada açılan ürüne verilir']);
    const sil = await h.call<{ code: string; error: string }>('patron', 'DELETE', `/admin/products/${bilet.id}`);
    expect([sil.status, sil.json.code, sil.json.error]).toEqual([409, 'synced_field', 'Asil yönetim panelinden gelen ürün Asil yönetim panelinde (Ürünler) kaldırılır; AsilPOS\'ta "Gizle" kullanın']);
    expect(panelUrunu('184')).toMatchObject({ name: bilet.name, price: bilet.price, priceL: bilet.priceL, kdvRate: bilet.kdvRate, categoryId: bilet.categoryId, isService: false, image: null, hidden: false, active: true });
  });

  it("Uzaktan'ın düzenle ve kaldır komutları aynı nedenle reddedilir; görünüm ve satış komutları kasada çalışır", async () => {
    const bilet = panelUrunu('184')!;
    const [duz, kal] = await uygula(komut('urun.duzenle', { id: bilet.id, fiyat: bilet.price + 1000 }), komut('urun.kaldir', { id: bilet.id }));
    expect(duz).toMatchObject({ durum: 'reddedildi', mesaj: PANELIN });
    expect(kal).toMatchObject({ durum: 'reddedildi', mesaj: 'Asil yönetim panelinden gelen ürün Asil yönetim panelinde (Ürünler) kaldırılır; AsilPOS\'ta "Gizle" kullanın' });
    expect(panelUrunu('184')).toMatchObject({ price: bilet.price, hidden: false, active: true });
    // Gizle ve Tükendi kasanın alanları (Uzaktan'ın `urun.gorunum` ve `urun.satis` komutları kasaya gider)
    const [gizle, tukendi] = await uygula(komut('urun.gorunum', { id: bilet.id, gorunur: false }), komut('urun.satis', { id: bilet.id, satista: false }));
    expect(gizle.durum).toBe('uygulandi');
    expect(tukendi.durum).toBe('uygulandi');
    expect(panelUrunu('184')).toMatchObject({ hidden: true, active: false });
  });

  it('kasa alanları, Tükendi ve Gizle kasada değişir; eşitleme onları geri almaz, Tükendi siteye gitmez', async () => {
    const bilet = panelUrunu('184')!;
    await h.ok('patron', 'PATCH', `/admin/products/${bilet.id}`, { shortName: 'BLT', hidden: false });
    const gonderilen = site.menuPosts.length;
    const acildi = await h.ok<{ site: string }>('mudur', 'POST', `/sync/products/${bilet.id}/availability`, { active: true });
    // Site kimliği olmayan ürün siteye bağlı değil: istek gitmez
    expect(site.menuPosts).toHaveLength(gonderilen);
    expect(acildi.site).not.toBe('guncellendi');
    await h.ok('mudur', 'POST', `/sync/products/${bilet.id}/availability`, { active: false });
    panel.degistir((p) => (p.items = p.items.map((i) => ((i as { id: string }).id === '184' ? kalem('184', 'Etkinlik bileti', 26000, { rev: 2, sort: 7 }) : i))));
    expect(await tur()).toMatchObject({ durum: 'uygulandi' });
    expect(panelUrunu('184')).toMatchObject({ price: 26000, shortName: 'BLT', hidden: false, active: false });
  });

  it('siteden gelen ve kasada açılan ürünün kuralı değişmedi', async () => {
    const latte = urunler().find((p) => p.siteMenuId === LATTE)!;
    const r = await h.call<{ code: string; error: string }>('patron', 'PATCH', `/admin/products/${latte.id}`, { price: 1 });
    expect([r.status, r.json.code]).toEqual([409, 'synced_field']);
    expect(r.json.error).toBe("Bu ürün siteden geliyor: ad, fiyat, boy, KDV ve kategori laffogato.net'in panelinde ya da Asil yönetim panelinde (Ürünler) değişir. AsilPOS'ta yalnız kasa alanları düzenlenir");
    // Kip `karma`: açılış verisi kipi söyler (AsilPOS Uzaktan › Menü kartının alt yazısı ve Yönetim › Ürünler buradan yazar)
    expect((await h.ok<{ integrations: { menuKipi?: string } }>('patron', 'GET', '/bootstrap')).integrations.menuKipi).toBe('karma');
    expect((await h.call<{ error: string }>('patron', 'DELETE', `/admin/products/${latte.id}`)).json.error).toBe(
      'Siteden gelen ürün laffogato.net\'in panelinde kaldırılır; AsilPOS\'ta "Gizle" kullanın',
    );
    const yerel = urunler().find((p) => !p.extSource && !p.isService)!;
    await h.ok('patron', 'PATCH', `/admin/products/${yerel.id}`, { price: yerel.price + 100 });
    expect(urunler().find((p) => p.id === yerel.id)!.price).toBe(yerel.price + 100);
    // Yönetim › Ürünler: kaynak "Panelden" diye ayrı gösterilir (ad sözlükten, KS25; Türkçesi eskisinin aynısı)
    const page = readFileSync(join(__dirname, '../src/pages/admin/MenuAdmin.tsx'), 'utf8');
    expect(page).toContain("const sourceOf = (p: { extSource: string | null }): Exclude<Source, ''> => (p.extSource === 'panel' ? 'panel' : p.extSource ? 'site' : 'yerel');");
    expect(page).toContain('const sourceLabel = (t: Ceviri, p: { extSource: string | null }) => t(`magazaUrun.kaynak.${sourceOf(p)}`);');
    expect([tr['magazaUrun.kaynak.site'], tr['magazaUrun.kaynak.panel'], tr['magazaUrun.kaynak.yerel']]).toEqual(['Siteden', 'Panelden', 'Yerel']);
    expect(page).toContain("value={duzenlemeYeri(t, fromPanel ? 'panel' : 'laffogato', boot.integrations.menuKipi)}");
  });
});

describe('siteden gelen ürünler bugünkü gibi', () => {
  it('panel eşitlemesi siteden gelen ve kasada açılan hiçbir ürüne dokunmadı', () => {
    const { db, schema } = client;
    const siteden = db.select().from(schema.products).where(eq(schema.products.extSource, 'laffogato')).all();
    expect(siteden.length).toBeGreaterThan(20);
    expect(siteden.every((p) => p.siteMenuId === p.extId && p.extRev === null && p.extRemovedAt === null)).toBe(true);
    expect(urunler().filter((p) => !p.extSource).every((p) => p.extRev === null && p.extRemovedAt === null && p.siteMenuId === null)).toBe(true);
    // Panelin kategorileri ayrı; site kategorilerinin adı ve sırası değişmedi
    expect(db.select().from(schema.categories).where(and(eq(schema.categories.extSource, 'panel'), eq(schema.categories.extKey, 'pc-14'))).all()).toHaveLength(1);
  });
});
