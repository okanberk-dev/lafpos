import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TUKENDI_KASA } from '@shared/eski-adlar';
import type { GecisRaporu, PanelMenuDurumu } from '@shared/panel-menu';
import type { OrderDTO } from '@shared/types';
import { type FakeSite, siteMenuFixture, startFakeSite } from './fake-site';
import { type Harness, PINS, startApp } from './harness';
import { kalem, PANEL_ADRESI, type SahteKalem, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Menünün Asil yönetim paneline geçişi (docs/03-ENTEGRASYON.md §4f; tasarım lafmaliyet `docs/planlar/kasa-menu-panelden.md`
 * §5.2–5.4, adım K4). Sabit veri gerçek kasa yedeğine benzer: kurulum verisindeki gerçek site menüsü (`menu-snapshot.json`,
 * `extSource = 'laffogato'`), kasada açılmış bir yerel ürün, sitenin listesinden çoktan düşmüş (sitenin imzalı menüsünde
 * yok) ve kasada kapalı duran bir eski site ürünü ve satışlı, kapanmış bir iş günü (Z). Sahte panelin listesi kasanın site
 * ürünlerinin aynısıdır (site kimliğiyle bağlı); sahte site (`fake-site.ts`) gerçek imzalı menü fikstürüyle.
 *
 * Kabul: kuru çalıştırma hiçbir şey yazmaz; engelleyen satırda geçiş yok; geçişte ve geri dönüşte ürün sayısı, ürünlerin
 * kimlikleri, adisyon kalemleri ve Z aynı; gün açıkken kasa kendiliğinden geçmez (gün kapalıyken: panel-gecisi-oto.test.ts).
 */
const ANAHTAR = 'm'.repeat(44);
const SITE_ANAHTARI = 's'.repeat(48);
/** Eski site ürününün site kimliği: sitenin menüsünde (herkese açık ve imzalı) yok */
const ESKI_SITE_KIMLIGI = 'mnu-eski-1';

let h: Harness;
let panel: SahteMenuPaneli;
let site: FakeSite;
let siteSatista: Map<string, boolean>;
let client: typeof import('../server/db/client');
let pm: typeof import('../server/sync/panel-menu');
let baglanti: typeof import('../server/sync/baglanti-dagitim');
let jobs: typeof import('../server/jobs');
let settings: typeof import('../server/lib/settings');

let saatMs = Date.now();
const saat = () => (saatMs += 61_000);
let gunId = '';
let yerelId = '';
let eskiId = '';
/** Sahte panelin başlangıç listesi (site ürünlerinin aynısı) */
let temizKalemler: SahteKalem[] = [];
let temizKategoriler: unknown[] = [];

const urunler = () => client.db.select().from(client.schema.products).all();
const kayit = () => client.db.select().from(client.schema.syncState).where(eq(client.schema.syncState.key, 'panel.menu')).get()?.value as Record<string, unknown> | undefined;
const denetim = () => client.db.select().from(client.schema.auditLog).all();
const kart = async () => (await h.ok<{ panelMenu: PanelMenuDurumu }>('patron', 'GET', '/sync/status')).panelMenu;
const acikGun = () => client.db.select().from(client.schema.businessDays).where(isNull(client.schema.businessDays.closedAt)).get();
const yedekler = async (ad: string) => {
  const { env } = await import('../server/env');
  const dir = join(env.dataDir, 'backups');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.includes(ad)) : [];
};

/**
 * Geçmiş: adisyon kalemleri, adisyonlar, ödemeler ve satışlı iş günü (Z). Denemelerin açıp kapattığı boş ikinci gün
 * (başka tarih) dışarıda
 */
const gecmis = () =>
  JSON.stringify([
    client.db.select().from(client.schema.orderItems).all(),
    client.db.select().from(client.schema.orders).all(),
    client.db.select().from(client.schema.payments).all(),
    client.db.select().from(client.schema.businessDays).where(eq(client.schema.businessDays.id, gunId)).all(),
  ]);
/** Kurulumdaki ürünlerin seçenek bağları */
const baglar = (ids: string[]) =>
  JSON.stringify(
    client.db
      .select()
      .from(client.schema.productOptionGroups)
      .all()
      .filter((b) => ids.includes(b.productId)),
  );
/** Bütün veritabanı (kuru çalıştırma için): ürünler, kategoriler, seçenekler, denetim kaydı ve geçmiş */
const dokum = () =>
  JSON.stringify([
    urunler(),
    client.db.select().from(client.schema.categories).all(),
    client.db.select().from(client.schema.optionGroups).all(),
    client.db.select().from(client.schema.optionItems).all(),
    denetim(),
    gecmis(),
    client.db.select().from(client.schema.productOptionGroups).all(),
  ]);
/**
 * Z ve gün sonu gövdesi API'den: raporlar ürünün kaynağına bakmadan aynı kalmalı. Tek fark POS-KİMLİK: panele bağlanan
 * ürünün satırı panelin satış kalemi kimliğini (`saleItemId`) de taşır (gönderim anındaki ürüne bakılır); karşılaştırma
 * dışında, geçiş testinde ayrıca denetlenir
 */
const zOf = async () => {
  const day = client.db.select().from(client.schema.businessDays).where(eq(client.schema.businessDays.id, gunId)).get()!;
  return JSON.stringify([
    day.summary,
    await h.ok('patron', 'GET', `/reports/summary?from=${day.date}&to=${day.date}`),
    await h.ok('patron', 'GET', `/reports/products?from=${day.date}&to=${day.date}`),
    await h.ok('patron', 'GET', `/sync/lafmaliyet/gun/${gunId}`),
    // Raporun üretildiği an (`asOf`) her istekte değişir
  ], (k, v) => (k === 'asOf' || k === 'saleItemId' ? undefined : v));
};

/** Boş ikinci gün açılır (satışlı güne dokunulmaz) */
async function gunAc() {
  if (acikGun()) return;
  client.db.update(client.schema.businessDays).set({ closedAt: null }).where(eq(client.schema.businessDays.id, 'gun-2')).run();
}
function gunKapat() {
  client.db.update(client.schema.businessDays).set({ closedAt: Date.now() }).where(isNull(client.schema.businessDays.closedAt)).run();
}

/** Kasa geçiş döneminde (`karma`), panel `panel` kipini istiyor: bağlantı sorusu bunu söyler */
async function karmaKasa(kaynak = 'panel') {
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
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR });
  pm = await import('../server/sync/panel-menu');
  baglanti = await import('../server/sync/baglanti-dagitim');
  jobs = await import('../server/jobs');
  settings = await import('../server/lib/settings');
  const { db, schema } = client;

  // Kasada açılmış yerel ürün (karaoke gibi) ve sitenin listesinden çoktan düşmüş eski site ürünü (site eşitlemesi onu
  // silmez, kapatır): kimliği sitenin menüsünde yok
  const ilkKategori = db.select().from(schema.categories).all()[0]!;
  yerelId = (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: 'Karaoke odası saati', categoryId: ilkKategori.id, price: 45000, kdvRate: 20 })).id;
  const siteUrunleri = db.select().from(schema.products).where(eq(schema.products.extSource, 'laffogato')).all();
  const eski = siteUrunleri.find((p) => p.name === 'Su')!;
  eskiId = eski.id;
  db.update(schema.products).set({ active: false, soldOutBy: 'site', extId: ESKI_SITE_KIMLIGI, siteMenuId: ESKI_SITE_KIMLIGI }).where(eq(schema.products.id, eskiId)).run();

  // Satışlı, kapanmış bir iş günü
  gunId = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 50000 })).id;
  const product = (name: string) => db.select().from(schema.products).where(eq(schema.products.name, name)).get()!;
  const method = (name: string) => h.boot.paymentMethods.find((x) => x.name === name)!;
  const sat = async (items: { name: string; size?: 'M' | 'L'; qty?: number }[], odeme: string) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const d = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: items.map((i) => ({ productId: product(i.name).id, qty: i.qty ?? 1, ...(i.size ? { size: i.size } : {}) })) });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: method(odeme).id, amount: d.total - d.paid });
  };
  await sat([{ name: 'Latte', size: 'M', qty: 2 }, { name: 'Espresso', size: 'M' }], 'Nakit');
  await sat([{ name: 'Latte', size: 'L' }, { name: 'San Sebastian' }], 'Kredi kartı');
  await sat([{ name: 'Karaoke odası saati', qty: 2 }], 'Kredi kartı');
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
  // Denemelerin açıp kapatacağı boş ikinci gün (ertesi tarih): satışlı gün ve Z'si hiç açılmaz
  const satisGunu = db.select().from(schema.businessDays).where(eq(schema.businessDays.id, gunId)).get()!;
  const ertesi = new Date(Date.parse(`${satisGunu.date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  db.insert(schema.businessDays).values({ id: 'gun-2', date: ertesi, zNo: satisGunu.zNo + 1, openedAt: Date.now(), closedAt: Date.now() }).run();

  // Panelin listesi: kasadaki her açık site ürünü site kimliğiyle bağlı bir kalem (eski site ürünü panelde yok); site
  // kategorileri `siteKey` ile
  const kategoriler = db.select().from(schema.categories).where(eq(schema.categories.extSource, 'laffogato')).all();
  temizKategoriler = kategoriler.map((c) => ({ key: `k-${c.extKey}`, name: c.name, sort: c.sort, siteKey: c.extKey }));
  const katAnahtari = new Map(kategoriler.map((c) => [c.id, `k-${c.extKey}`]));
  temizKalemler = siteUrunleri
    .filter((p) => p.id !== eskiId)
    .map((p, i) => kalem(String(1000 + i), p.name, p.price, { priceMinorL: p.priceL ?? 0, kdv: p.kdvRate, siteMenuId: p.siteMenuId, category: katAnahtari.get(p.categoryId)!, rev: 3 }));

  // Site bağlı ve imzalı (kurulum ve satışlar bittikten sonra): rapor eski site ürününü sitenin imzalı menüsüyle ayırır
  site = await startFakeSite(SITE_ANAHTARI);
  siteSatista = new Map(site.panelActive);
  Object.assign(env, { laffogatoUrl: site.url, laffogatoPanelSecret: SITE_ANAHTARI });
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  h?.cleanup();
  await site?.close();
});

/** Her deneme aynı kasayla başlar: kip kaydı yok, ürünler kurulumdaki kaynaklarıyla, panelin listesi temiz */
let baslangic: { urun: ReturnType<typeof urunler>; gecmis: string } | null = null;
beforeEach(async () => {
  // Önceki denemede arka planda başlamış tur (bağlantı sorusu: `void panelMenuTuru()`) bitmeden yeni deneme başlamaz;
  // yoksa yavaş makinede (CI) tur kilidi tutarken istek 409 `gecis_suruyor` döner
  await pm.panelMenuTurlariBitti();
  const { db, schema } = client;
  if (!baslangic) baslangic = { urun: urunler(), gecmis: gecmis() };
  // Önceki denemenin geçişini geri al (ürünler kurulumdaki hâline)
  for (const p of baslangic.urun) db.update(schema.products).set(p).where(eq(schema.products.id, p.id)).run();
  const ids = new Set(baslangic.urun.map((p) => p.id));
  for (const p of urunler()) {
    if (ids.has(p.id)) continue;
    db.delete(schema.productOptionGroups).where(eq(schema.productOptionGroups.productId, p.id)).run();
    db.delete(schema.products).where(eq(schema.products.id, p.id)).run();
  }
  db.delete(schema.categories).where(eq(schema.categories.extSource, 'panel')).run();
  db.delete(schema.syncState).where(eq(schema.syncState.key, 'panel.menu')).run();
  gunKapat();
  pm.resetPanelMenu();
  Object.assign(panel, { kaynak: 'site', menuAlani: true, menuUcu: true, zorla: null, ag: false, anahtar: ANAHTAR, sube: 'marina' });
  panel.items = temizKalemler.map((k) => ({ ...k }));
  panel.categories = temizKategoriler;
  panel.degistir(() => undefined);
  panel.istekler.length = 0;
  panel.raporlar.length = 0;
  Object.assign(site, { menu: siteMenuFixture(), panelActive: new Map(siteSatista), panelOnMenu: new Map(), panelPrices: new Map(), panelMenuStatus: [], calls: [], menuRequests: [] });
  jobs.resetMenuScheduler();
});

describe('Panele geçişi dene (kuru çalıştırma)', () => {
  it('raporu çıkarır, hiçbir şey yazmaz; eşleşen, eski site ürünü, yerel ürün ve panelde olup kasada olmayan', async () => {
    await karmaKasa();
    const latte = temizKalemler.find((k) => k.name === 'Latte')!;
    panel.degistir((p) => (p.items = [...p.items, kalem('2001', 'Fıstıklı Latte', 19500, { priceMinorL: 21500, category: latte.category })]));
    const once = dokum();
    const rapor = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(dokum()).toBe(once);
    expect(rapor).toMatchObject({
      kaynak: 'panel',
      kip: 'karma',
      engelleyen: 0,
      genel: [],
      sayilar: { eslesen: temizKalemler.length, alanFarki: 0, kasadaVar: 0, eskiSite: 1, paneldeVar: 1, cakisan: 0, yerel: baslangic!.urun.filter((p) => !p.extSource).length, zatenPanel: 0 },
      // Panelin rapor ucu yok (P6'dan önce: 404): rapor yalnız kasada
      panele: 'yalniz-kasa',
    });
    expect(rapor.satirlar.filter((s) => s.tur !== 'yerel').map((s) => [s.tur, s.ad, s.engeller])).toEqual([
      ['panelde-var', 'Fıstıklı Latte', false],
      ['eski-site', 'Su', false],
    ]);
    expect(rapor.satirlar.find((s) => s.urunId === yerelId)).toMatchObject({ tur: 'yerel', ad: 'Karaoke odası saati', engeller: false });
    // Liste koşulsuz istendi (tamamı), kasanın kipi raporlandı; özeti panelin rapor ucuna gitti
    const menu = panel.menuIstekleri();
    expect(menu).toHaveLength(1);
    expect(menu[0]).toMatchObject({ ifNoneMatch: null, sorgu: { sube: 'marina', kip: 'karma' } });
    expect(panel.istekler.filter((i) => i.path === '/api/panel/pos/menu/rapor')).toHaveLength(1);
    // Eski site ürünü için sitenin imzalı menüsü bir kez okundu; herkese açık menüye istek yok
    expect(site.calls).toEqual(['GET /api/panel/menu']);
    // Kart son raporu gösterir; yalnız raporun kendisi durum kaydına girdi
    expect(await kart()).toMatchObject({ kip: 'karma', istenen: 'panel', rapor: { engelleyen: 0, panele: 'yalniz-kasa' } });
    expect(pm.panelMenuKipi()).toBe('karma');
  });

  it('kasada Tükendi ama sitede duran ürün eski sayılmaz, geçişi engeller; sitenin menüsünden kalkınca eski olur; site okunamazsa kapalı ürün engeller', async () => {
    await karmaKasa();
    const { db, schema } = client;
    // San Sebastian akşam bitti, kasada Tükendi (gün kapanınca sıfırlanmaz); panelde bu şubenin listesinde yok (şube üyeliği eksik)
    const tatli = urunler().find((p) => p.name === 'San Sebastian')!;
    db.update(schema.products).set({ active: false, soldOutBy: TUKENDI_KASA }).where(eq(schema.products.id, tatli.id)).run();
    panel.degistir((p) => (p.items = temizKalemler.filter((k) => k.siteMenuId !== tatli.siteMenuId)));
    const once = dokum();
    const rapor = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(dokum()).toBe(once);
    expect(rapor.engelleyen).toBe(1);
    expect(rapor.satirlar.find((s) => s.urunId === tatli.id)).toMatchObject({ tur: 'kasada-var', engeller: true });
    expect(rapor.satirlar.find((s) => s.urunId === tatli.id)!.detay).toMatch(/^Kasada kapalı \(Tükendi ya da porsiyonu bitmiş\) ama sitenin menüsünde duruyor\. Asil yönetim panelinin bu şubeye listesinde yok/);
    expect(rapor.satirlar.find((s) => s.urunId === eskiId)).toMatchObject({ tur: 'eski-site', engeller: false });
    // Gece "Panele geç" de raporu yeniden çıkarır: aynı satır geçişi engeller, yedek alınmaz, hiçbir şey yazılmaz
    const r = await h.call<{ code: string; rapor: GecisRaporu }>('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(r).toMatchObject({ status: 409, json: { code: 'gecis_engelli', rapor: { engelleyen: 1 } } });
    expect(dokum()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(await yedekler('panele-gecis')).toEqual([]);
    // Porsiyonu biten ürün de aynı
    db.update(schema.products).set({ soldOutBy: null, portionsLeft: 0 }).where(eq(schema.products.id, tatli.id)).run();
    const porsiyonlu = dokum();
    expect((await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene')).satirlar.find((s) => s.urunId === tatli.id)).toMatchObject({ tur: 'kasada-var', engeller: true });

    // Site kalemi menüden kaldırdı (`onMenu: false`): artık eski site ürünü, engel yok
    site.panelOnMenu.set(tatli.siteMenuId!, false);
    const kalkti = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(kalkti.engelleyen).toBe(0);
    expect(kalkti.satirlar.find((s) => s.urunId === tatli.id)).toMatchObject({ tur: 'eski-site', engeller: false });

    // Sitenin imzalı menüsü okunamadı: kasada kapalı her eşleşmeyen site ürünü (eski olan dahil) engeller, nedeniyle
    site.panelMenuStatus.push(503);
    const okunamadi = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(okunamadi.engelleyen).toBe(2);
    for (const id of [tatli.id, eskiId]) {
      const s = okunamadi.satirlar.find((x) => x.urunId === id)!;
      expect(s).toMatchObject({ tur: 'kasada-var', engeller: true });
      expect(s.detay).toMatch(/^Kasada kapalı; sitenin menüsü okunamadı \(Panel menüsü alınamadı \(HTTP 503\)\), sitede durup durmadığı bilinmiyor\./);
    }
    // Site bağlantısı yoksa da bilinmez
    const { env } = await import('../server/env');
    const url = env.laffogatoUrl;
    env.laffogatoUrl = '';
    try {
      const baglantisiz = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
      expect(baglantisiz.satirlar.find((x) => x.urunId === eskiId)).toMatchObject({ tur: 'kasada-var', engeller: true });
      expect(baglantisiz.satirlar.find((x) => x.urunId === eskiId)!.detay).toMatch(/site bağlantısı ya da anahtarı kurulmamış/);
    } finally {
      env.laffogatoUrl = url;
    }
    expect(dokum()).toBe(porsiyonlu);
  });

  it('panel yanıt vermezse (zaman aşımı, 500, tanıdığı kasaya 503) düğme bunu söyler, hiçbir şey değişmez', async () => {
    await karmaKasa();
    const once = dokum();
    const dene = async () => (await h.call<{ code: string; error: string }>('patron', 'POST', '/sync/panel-menu/gecis/dene')).json;
    panel.sustu = true;
    expect(await dene()).toMatchObject({ code: 'panel_yanit', error: 'Asil yönetim paneli şu an yanıt vermiyor; hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin' });
    Object.assign(panel, { sustu: 'devam', sayfa: 2 });
    expect(await dene()).toMatchObject({ code: 'panel_yanit', error: 'Asil yönetim paneli şu an yanıt vermiyor; hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin' });
    Object.assign(panel, { sustu: false, sayfa: 2000 });
    for (const [status, error] of [[500, 'server_error'], [503, 'not_configured']] as const) {
      panel.zorla = { status, body: { error } };
      expect(await dene()).toMatchObject({ code: 'panel_yanit', error: `Asil yönetim paneli şu an yanıt vermiyor (HTTP ${status}); hiçbir şey değişmedi, birkaç dakika sonra yeniden deneyin` });
    }
    panel.zorla = null;
    expect(dokum()).toBe(once);
  });

  it('engelleyenleri gösterir: fiyat ve KDV farkı, panelde olmayan satıştaki ürün, aynı site kalemi iki kalemde; ad farkı uyarı', async () => {
    await karmaKasa();
    const [latte, espresso, cay, dorduncu] = ['Latte', 'Espresso', 'Çay', 'San Sebastian'].map((n) => temizKalemler.find((k) => k.name === n)!);
    panel.degistir((p) => {
      p.items = temizKalemler
        .filter((k) => k.id !== cay.id)
        .map((k) =>
          k.id === latte.id
            ? { ...k, priceMinor: k.priceMinor + 500 }
            : k.id === espresso.id
              ? { ...k, kdv: k.kdv === 20 ? 10 : 20, name: 'Espresso (tek)' }
              : k.id === dorduncu.id
                ? { ...k, name: 'San Sebastian Cheesecake' }
                : k,
        );
      p.items.push(kalem('2002', 'Latte kopyası', 1000, { siteMenuId: latte.siteMenuId, category: latte.category }));
    });
    const once = dokum();
    const rapor = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(dokum()).toBe(once);
    const satir = (ad: string) => rapor.satirlar.find((s) => s.ad === ad);
    expect(rapor.engelleyen).toBe(3);
    expect(rapor.satirlar.filter((s) => s.engeller).map((s) => s.tur)).toEqual(['cakisan', 'kasada-var', 'alan-farki']);
    expect(satir('Latte')).toMatchObject({ tur: 'cakisan', engeller: true });
    expect(satir('Çay')).toMatchObject({ tur: 'kasada-var', engeller: true });
    expect(satir('Espresso')).toMatchObject({ tur: 'alan-farki', engeller: true });
    expect(satir('Espresso')!.detay).toMatch(/^KDV kasada %\d+, panelde %\d+; ad kasada “Espresso”, panelde “Espresso \(tek\)”$/);
    expect(satir('San Sebastian')).toMatchObject({ tur: 'alan-farki', engeller: false });
    // Fiyat farkı da engeller
    panel.degistir((p) => (p.items = temizKalemler.map((k) => (k.id === latte.id ? { ...k, priceMinor: k.priceMinor + 500 } : k))));
    const fiyat = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(fiyat.satirlar.find((s) => s.ad === 'Latte')).toMatchObject({ tur: 'alan-farki', engeller: true });
    expect(fiyat.satirlar.find((s) => s.ad === 'Latte')!.detay).toMatch(/^fiyat kasada ₺[\d.,]+, panelde ₺[\d.,]+$/);
  });

  it('K4b: boş ya da kısmen bozuk site okuması okunamadı sayılır; kapalı eski site ürünü engeller', async () => {
    await karmaKasa();
    const once = dokum();
    const dene = () => h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    const eskiSatir = (r: GecisRaporu) => r.satirlar.find((x) => x.urunId === eskiId)!;
    // Bir kalemin Satışta bilgisi bozuk (metin): okuma eksik, listede görünmeyen kapalı ürün eski sayılmaz
    site.panelExtra = [{ id: 'mnu-bozuk', isActive: 'evet' as unknown as boolean, priceMinor: 1000, priceMinorL: 0 }];
    try {
      const bozuk = await dene();
      expect(eskiSatir(bozuk)).toMatchObject({ tur: 'kasada-var', engeller: true });
      expect(eskiSatir(bozuk).detay).toMatch(/^Kasada kapalı; sitenin menüsü eksik okundu \(okunamayan kalem var\), sitede durup durmadığı bilinmiyor\./);
    } finally {
      site.panelExtra = [];
    }
    // Boş liste (200, `items: []`)
    for (const id of site.panelActive.keys()) site.panelMissing.add(id);
    try {
      const bos = await dene();
      expect(eskiSatir(bos)).toMatchObject({ tur: 'kasada-var', engeller: true });
      expect(eskiSatir(bos).detay).toMatch(/^Kasada kapalı; sitenin menüsü boş geldi, sitede durup durmadığı bilinmiyor\./);
    } finally {
      site.panelMissing.clear();
    }
    // Temiz okumada yine eski site ürünü, engel yok; hiçbir şey yazılmadı
    expect(eskiSatir(await dene())).toMatchObject({ tur: 'eski-site', engeller: false });
    expect(dokum()).toBe(once);
  });

  it('bozuk kalem ve tam gelmeyen liste genel engeldir', async () => {
    await karmaKasa();
    panel.degistir((p) => p.items.push({ id: '3001', name: 'Bozuk', rev: 1 }));
    const r = await h.ok<GecisRaporu>('patron', 'POST', '/sync/panel-menu/gecis/dene');
    expect(r.genel).toHaveLength(1);
    expect(r.genel[0]).toMatch(/^1 kalem eksik ya da bozuk geldi/);
    expect(r.engelleyen).toBeGreaterThanOrEqual(1);
  });

  it('yalnız patron ve yönetici; kasa geçiş döneminde değilse ya da panel bağlı değilse istek gitmez', async () => {
    await karmaKasa();
    expect((await h.call('kasa', 'POST', '/sync/panel-menu/gecis/dene')).status).toBe(403);
    expect((await h.call('kasa', 'POST', '/sync/panel-menu/gecis')).status).toBe(403);
    expect((await h.call('kasa', 'POST', '/sync/panel-menu/geri')).status).toBe(403);
    settings.setSyncState('panel.menu', { kip: 'site', alan: true });
    expect(await h.call('mudur', 'POST', '/sync/panel-menu/gecis/dene')).toMatchObject({ status: 409, json: { code: 'karma_degil' } });
    expect(panel.menuIstekleri()).toHaveLength(0);
  });
});

describe('Panele geç: yalnız düğmeyle, engelleyen yokken, gün kapalıyken', () => {
  it('gün açıkken kasa kendiliğinden geçmez: panel `panel` dese de bağlantı soruları, gün açılışı ve menü turları kipi değiştirmez (gün kapalıyken kendiliğinden geçiş: tests/panel-gecisi-oto.test.ts)', async () => {
    await gunAc();
    await karmaKasa();
    await baglanti.connectionsTick();
    await pm.onPanelMenuDayOpened({ now: saat() });
    await pm.panelMenuTuru({ now: saat() });
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(urunler().filter((p) => p.extSource === 'laffogato')).toHaveLength(baslangic!.urun.filter((p) => p.extSource === 'laffogato').length);
    expect(await yedekler('panele-gecis')).toEqual([]);
  });

  it('engelleyen satırda geçiş yok: hiçbir şey yazılmaz, yedek alınmaz, rapor yanıtta', async () => {
    await karmaKasa();
    const latte = temizKalemler.find((k) => k.name === 'Latte')!;
    panel.degistir((p) => (p.items = temizKalemler.map((k) => (k.id === latte.id ? { ...k, priceMinor: k.priceMinor - 500 } : k))));
    const once = dokum();
    const r = await h.call<{ code: string; rapor: GecisRaporu }>('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('gecis_engelli');
    expect(r.json.rapor.engelleyen).toBe(1);
    expect(dokum()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('karma');
    expect(await yedekler('panele-gecis')).toEqual([]);
    expect(await kart()).toMatchObject({ rapor: { engelleyen: 1 } });
  });

  it('önkoşullar: panel istemiyorsa, gün açıksa, kasa geçiş döneminde değilse geçilmez', async () => {
    await karmaKasa('karma');
    expect(await h.call('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).toMatchObject({ status: 409, json: { code: 'panel_istemiyor' } });
    await karmaKasa('panel');
    await gunAc();
    expect(await h.call('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).toMatchObject({ status: 409, json: { code: 'gun_acik' } });
    gunKapat();
    settings.setSyncState('panel.menu', { kip: 'site', alan: true, istenen: 'panel' });
    expect(await h.call('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).toMatchObject({ status: 409, json: { code: 'karma_degil' } });
    expect(panel.menuIstekleri()).toHaveLength(0);
    expect(pm.panelMenuKipi()).toBe('site');
  });

  it('yedek alınamazsa geçiş yok', async () => {
    await karmaKasa();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const once = dokum();
    await expect(
      pm.paneleGec({
        kim: 'Deneme',
        now: saat(),
        backup: async () => {
          throw new Error('ENOSPC');
        },
      }),
    ).rejects.toMatchObject({ status: 500, code: 'yedek_yok' });
    warn.mockRestore();
    expect(dokum()).toBe(once);
    expect(pm.panelMenuKipi()).toBe('karma');
  });
});

describe('geçiş ve geri dönüş: ürün sayısı, kimlikler, adisyon kalemleri ve Z aynı', () => {
  it('panele geçiş yedekle ve tek işlemde; panel eşitlemesi siteye bağlı ürünü de yönetir; kasada geri dönüş ters etiketler', async () => {
    await karmaKasa();
    const zOnce = await zOf();
    const once = urunler();
    const baglarOnce = baglar(once.map((p) => p.id));
    const siteOnce = once.filter((p) => p.extSource === 'laffogato');
    const r = await h.ok<{ rapor: GecisRaporu; gecis: { urun: number; yeni: number; eskiSite: number; yedek: string; kim: string } }>('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(r.gecis).toMatchObject({ urun: temizKalemler.length, yeni: 0, eskiSite: 1, kim: 'Patron' });
    expect(r.gecis.yedek).toMatch(/panele-gecis-oncesi-\d{8}-\d{6}\.db$/);
    expect(await yedekler('panele-gecis-oncesi')).toEqual([r.gecis.yedek]);
    expect(pm.panelMenuKipi()).toBe('panel');

    // Ürün sayısı ve kimlikleri aynı; site ürünleri panele bağlandı (site kimliği yerinde), eski site ürünü işaretlendi
    const sonra = urunler();
    expect(sonra.map((p) => p.id).sort()).toEqual(once.map((p) => p.id).sort());
    const byId = new Map(sonra.map((p) => [p.id, p]));
    for (const p of siteOnce) {
      const s = byId.get(p.id)!;
      if (p.id === eskiId) {
        expect(s).toMatchObject({ extSource: 'laffogato', extId: p.extId, siteMenuId: p.siteMenuId });
        expect(s.extRemovedAt).not.toBeNull();
        continue;
      }
      const k = temizKalemler.find((x) => x.siteMenuId === p.siteMenuId)!;
      expect(s).toMatchObject({ extSource: 'panel', extId: k.id, extRev: 3, siteMenuId: p.siteMenuId, name: p.name, price: p.price, priceL: p.priceL, kdvRate: p.kdvRate, categoryId: p.categoryId, active: p.active, hidden: p.hidden, sort: p.sort, extRemovedAt: null });
    }
    expect(byId.get(yerelId)).toMatchObject({ extSource: null, extId: null });
    // Adisyon kalemleri, adisyonlar, ödemeler, iş günü ve Z aynı
    expect(gecmis()).toBe(baslangic!.gecmis);
    expect(baglar(once.map((p) => p.id))).toBe(baglarOnce);
    expect(await zOf()).toBe(zOnce);
    // POS-KİMLİK: panele bağlanan site ürününün gün sonu satırı panelin kalemini de taşır (boy ve site kimliği aynı)
    const gun = await h.ok<{ lines: { siteMenuId: string | null; saleItemId?: string }[] }>('patron', 'GET', `/sync/lafmaliyet/gun/${gunId}`);
    const bagli = gun.lines.filter((l) => l.siteMenuId && temizKalemler.some((k) => k.siteMenuId === l.siteMenuId) && siteOnce.some((p) => p.siteMenuId === l.siteMenuId && p.id !== eskiId));
    expect(bagli.length).toBeGreaterThan(0);
    for (const l of bagli) expect(l.saleItemId).toBe(temizKalemler.find((k) => k.siteMenuId === l.siteMenuId)!.id);
    expect(denetim().at(-1)).toMatchObject({ action: 'menu.kaynak' });
    expect(denetim().at(-1)!.message).toMatch(new RegExp(`^Menünün kaynağı Asil yönetim paneli oldu \\(Patron\\): ${temizKalemler.length} ürün eşlendi, 1 eski site ürünü menüden kaldırılmış sayıldı; satırlar, adisyon kalemleri ve Z aynı \\(önce yedek alındı: `));
    expect(await kart()).toMatchObject({ kip: 'panel', urun: temizKalemler.length, gecis: { yon: 'panel', urun: temizKalemler.length } });

    // `panel` kipinde menü panelden: fiyat değişikliği siteye bağlı ürüne de gelir; yeni bağlı kalem site kimliğiyle açılır
    const latte = temizKalemler.find((k) => k.name === 'Latte')!;
    panel.degistir((p) => {
      p.items = p.items.map((k) => ((k as SahteKalem).id === latte.id ? { ...(k as SahteKalem), priceMinor: latte.priceMinor + 1000, rev: 4 } : k));
      p.items.push(kalem('2003', 'Fıstıklı Latte', 19500, { siteMenuId: 'mnu-yeni-1', category: latte.category }));
    });
    await baglanti.pullConnections();
    await gunAc();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    const latteUrun = urunler().find((p) => p.siteMenuId === latte.siteMenuId)!;
    expect(latteUrun).toMatchObject({ price: latte.priceMinor + 1000, extSource: 'panel' });
    const yeni = urunler().find((p) => p.siteMenuId === 'mnu-yeni-1')!;
    expect(yeni).toMatchObject({ extSource: 'panel', extId: '2003', name: 'Fıstıklı Latte' });
    // Site kategorisindeki bağlı kaleme site seçenekleri ilk gelişte bağlanır (Latte'ninkiyle aynı gruplar)
    const gruplar = (id: string) =>
      client.db
        .select({ g: client.schema.productOptionGroups.groupId })
        .from(client.schema.productOptionGroups)
        .where(eq(client.schema.productOptionGroups.productId, id))
        .all()
        .map((x) => x.g)
        .sort();
    expect(gruplar(yeni.id).length).toBeGreaterThan(0);
    gunKapat();

    // Kasada acil geri dönüş: hemen, ters etiketleme; ürünler yeniden siteden, kimlikler ve geçmiş aynı
    const geri = await h.ok<{ yon: string; urun: number; eskiSite: number }>('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
    expect(geri).toMatchObject({ yon: 'geri', urun: temizKalemler.length + 1, eskiSite: 1 });
    expect(pm.panelMenuKipi()).toBe('karma');
    const donus = new Map(urunler().map((p) => [p.id, p]));
    for (const p of siteOnce) expect(donus.get(p.id)).toMatchObject({ extSource: 'laffogato', extId: p.siteMenuId, siteMenuId: p.siteMenuId, extRemovedAt: null });
    // Geçişten sonra panelden açılan bağlı ürün de siteye döner (site eşitlemesi yönetir); yerel ürün yerel
    expect(donus.get(yeni.id)).toMatchObject({ extSource: 'laffogato', extId: 'mnu-yeni-1' });
    expect(donus.get(yerelId)).toMatchObject({ extSource: null });
    expect(gecmis()).toBe(baslangic!.gecmis);
    expect(baglar(once.map((p) => p.id))).toBe(baglarOnce);
    expect(urunler()).toHaveLength(once.length + 1);
    expect(await zOf()).toBe(zOnce);
    expect(denetim().at(-1)!.message).toMatch(/^Menünün kaynağı değişti: laffogato\.net ve Asil yönetim paneli \(geçiş dönemi\) \(Asil yönetim panelinden geri dönüş, Patron\)/);
    expect(await yedekler('siteye-donus-oncesi')).toHaveLength(1);
    // Panel `panel` demeye devam etse de kasa kendiliğinden yeniden geçmez
    await baglanti.pullConnections();
    await pm.panelMenuTuru({ now: saat() });
    expect(pm.panelMenuKipi()).toBe('karma');
  });

  it('panel geri alırsa: `karma` gün kapanınca yedekle ters etiketler; `site` hemen', async () => {
    await karmaKasa();
    const zOnce = await zOf();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(pm.panelMenuKipi()).toBe('panel');
    // Panel `karma` der, gün açık: bekler
    await gunAc();
    panel.kaynak = 'karma';
    await baglanti.pullConnections();
    expect(pm.panelMenuKipi()).toBe('panel');
    expect(kayit()).toMatchObject({ bekleyen: 'karma' });
    // Gün kapanınca yedekle geri dönüş
    gunKapat();
    site.calls = [];
    expect(await pm.panelKipUygula({ backup: async () => '/yedekler/asilpos-menu-kaynagi-oncesi-20261201-0300.db', now: saat() })).toBe(true);
    expect(pm.panelMenuKipi()).toBe('karma');
    // Gece siteye istek gitmez (kural 6): site menüsü gün açılınca bir kez ETag'siz eşitlenir
    await vi.waitFor(() => expect(jobs.menuSyncDirty()).toBe(true));
    expect(site.calls).toEqual([]);
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
    expect(await kart()).toMatchObject({ kip: 'karma', bekleyen: null, gecis: { yon: 'geri', kim: 'Asil yönetim paneli', yedek: 'asilpos-menu-kaynagi-oncesi-20261201-0300.db' } });
    expect(gecmis()).toBe(baslangic!.gecmis);
    expect(await zOf()).toBe(zOnce);

    // Yeniden panele; panel bu kez şubeyi siteye alır: gün açıkken de hemen, ters etiketlemeyle
    panel.kaynak = 'panel';
    await baglanti.pullConnections();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(pm.panelMenuKipi()).toBe('panel');
    await gunAc();
    panel.kaynak = 'site';
    await baglanti.pullConnections();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
    expect(urunler().find((p) => p.id === eskiId)).toMatchObject({ extRemovedAt: null });
    expect(urunler()).toHaveLength(baslangic!.urun.length);
    gunKapat();
    expect(await zOf()).toBe(zOnce);
  });
});

describe('panel kipinde site eşitlemesi daralır', () => {
  it('ürün açmaz, ad ve fiyat yazmaz; yalnız site kimliği olan ürünün Satışta bilgisi ve seçenek grupları', async () => {
    await karmaKasa();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    const lm = await import('../server/sync/laffogato-menu');
    const snapshot = JSON.parse(readFileSync(join(__dirname, '../server/db/menu-snapshot.json'), 'utf8')) as import('../server/sync/laffogato-menu').SiteMenu;
    // Sitede: bütün fiyatlar farklı, adlar farklı, yeni bir kalem; imzalı okumada Latte Tükendi
    const menu = structuredClone(snapshot);
    for (const c of menu.categories) for (const i of c.items) Object.assign(i, { priceMinor: i.priceMinor + 100, name: `${i.name} (site)` });
    menu.categories[0]!.items.push({ id: 'mnu-sitede-yeni', categoryKey: menu.categories[0]!.key, name: 'Sitede yeni', priceMinor: 5000, priceLargeMinor: null });
    const latte = urunler().find((p) => p.name === 'Latte')!;
    const imzali: import('../server/sync/laffogato-menu').PanelMenu = new Map(
      urunler()
        .filter((p) => p.siteMenuId)
        .map((p) => [p.siteMenuId!, { isActive: p.id !== latte.id, onMenu: true, priceMinor: p.price + 100, priceMinorL: (p.priceL ?? 0) + 100 }]),
    );
    const once = urunler();
    const { preview } = lm.panelKipiSiteEsitlemesi(client.db, menu, { panel: imzali }, false);
    expect(preview.changes).toEqual([{ kind: 'kalkti', productId: latte.id, extId: latte.siteMenuId, name: 'Latte', detail: 'Sitede Tükendi' }]);
    expect(urunler()).toEqual(once);
    const r = client.tx((t) => lm.panelKipiSiteEsitlemesi(t, menu, { panel: imzali }, true).result);
    expect(r).toEqual({ created: 0, updated: 1, deactivated: 1, reactivated: 0 });
    const sonra = urunler();
    expect(sonra).toHaveLength(once.length);
    for (const p of once) {
      const s = sonra.find((x) => x.id === p.id)!;
      expect({ name: s.name, price: s.price, priceL: s.priceL, kdvRate: s.kdvRate, categoryId: s.categoryId, extSource: s.extSource }).toEqual({
        name: p.name,
        price: p.price,
        priceL: p.priceL,
        kdvRate: p.kdvRate,
        categoryId: p.categoryId,
        extSource: p.extSource,
      });
    }
    // Menüde olup bu şubede Tükendi: kilit kasanın (sitenin kuralı, `soldOutByAfterSync`)
    expect(sonra.find((p) => p.id === latte.id)).toMatchObject({ active: false, soldOutBy: TUKENDI_KASA });
    expect(sonra.find((p) => p.siteMenuId === 'mnu-sitede-yeni')).toBeUndefined();
    // İmzalı okuma yoksa (keep) Satışta bilgisi de değişmez
    const keep = client.tx((t) => lm.panelKipiSiteEsitlemesi(t, menu, { panel: imzali, keep: true }, true).result);
    expect(keep.updated).toBe(0);
  });

  it('uçtan uca: site eşitlemesi (runMenuSync) panel kipinde ürün açmaz, ad ve fiyat yazmaz; panel bağlantısı kalksa da dar kalır', async () => {
    await karmaKasa();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(pm.panelMenuKipi()).toBe('panel');
    const { runMenuSync } = await import('../server/sync/menu-sync');
    // Sitede: bütün adlar ve fiyatlar farklı, yeni bir kalem, eski site ürününün kimliği yeniden listede; imzalı okumada
    // fiyatlar farklı, Latte bu şubede Tükendi (menüde)
    const latte = urunler().find((p) => p.name === 'Latte')!;
    const menu = structuredClone(site.menu);
    for (const c of menu.categories) for (const i of c.items) Object.assign(i, { priceMinor: i.priceMinor + 100, name: `${i.name} (site)` });
    menu.categories[0]!.items.push({ id: 'mnu-sitede-yeni', name: 'Sitede yeni', priceMinor: 5000, priceLargeMinor: null });
    menu.categories[0]!.items.push({ id: ESKI_SITE_KIMLIGI, name: 'Su (site)', priceMinor: 9000, priceLargeMinor: null });
    site.menu = menu;
    site.panelExtra = [
      { id: 'mnu-sitede-yeni', isActive: true, priceMinor: 5000, priceMinorL: 0 },
      { id: ESKI_SITE_KIMLIGI, isActive: true, priceMinor: 9000, priceMinorL: 0 },
    ];
    for (const p of urunler()) if (p.siteMenuId) site.panelPrices.set(p.siteMenuId, { priceMinor: p.price + 100, priceMinorL: (p.priceL ?? 0) + (p.priceL ? 100 : 0) });
    site.panelActive.set(latte.siteMenuId!, false);
    site.panelOnMenu.set(latte.siteMenuId!, true);
    const kategoriler = () => JSON.stringify(client.db.select().from(client.schema.categories).all());
    const once = urunler();
    const katOnce = kategoriler();
    const alanlar = (p: (typeof once)[number]) => ({ name: p.name, price: p.price, priceL: p.priceL, kdvRate: p.kdvRate, categoryId: p.categoryId, extSource: p.extSource, extId: p.extId, extRemovedAt: p.extRemovedAt, image: p.image });
    try {
      const r = await runMenuSync({ apply: true, force: true });
      expect(r.status).toBe('uygulandi');
      // Dar eşitleme ürünü menüden kaldırmaz, geri almaz (K8'in kaldırması yalnız geniş eşitlemede)
      expect(r.result).toEqual({ created: 0, updated: 1, deactivated: 1, reactivated: 0, removed: 0, restored: 0 });
      expect(r.cdnStale).toBeUndefined();
      const sonra = urunler();
      expect(sonra).toHaveLength(once.length);
      for (const p of once) expect(alanlar(sonra.find((x) => x.id === p.id)!)).toEqual(alanlar(p));
      expect(kategoriler()).toBe(katOnce);
      // Yalnız Satışta: Latte kapandı (menüde olup bu şubede Tükendi: kilit kasanın); eski site ürününe dokunulmadı
      expect(sonra.find((p) => p.id === latte.id)).toMatchObject({ active: false, soldOutBy: TUKENDI_KASA });
      expect(sonra.find((p) => p.id === eskiId)).toEqual(once.find((p) => p.id === eskiId));
      expect(sonra.filter((p) => p.id !== latte.id)).toEqual(once.filter((p) => p.id !== latte.id));

      // K8: eksiksiz imzalı listede olmayan `laffogato` ürünü geniş eşitlemede kaldırılırdı; panel kipinde hiçbir site
      // eşitlemesi eski site ürününe `ext_removed_at` yazmaz, onu silmez
      const eskiOnce = once.find((p) => p.id === eskiId)!;
      client.db.update(client.schema.products).set({ extRemovedAt: null }).where(eq(client.schema.products.id, eskiId)).run();
      site.panelExtra = [{ id: 'mnu-sitede-yeni', isActive: true, priceMinor: 5000, priceMinorL: 0 }];
      const dar = await runMenuSync({ apply: true, force: true });
      expect(dar.result).toMatchObject({ removed: 0, restored: 0 });
      expect(urunler().find((p) => p.id === eskiId)).toMatchObject({ extSource: 'laffogato', extRemovedAt: null });
      client.db.update(client.schema.products).set({ extRemovedAt: eskiOnce.extRemovedAt }).where(eq(client.schema.products.id, eskiId)).run();
      site.panelExtra = [
        { id: 'mnu-sitede-yeni', isActive: true, priceMinor: 5000, priceMinorL: 0 },
        { id: ESKI_SITE_KIMLIGI, isActive: true, priceMinor: 9000, priceMinorL: 0 },
      ];

      // Panel bağlantısı kalktı (anahtar silindi): kip kayıtta `panel`, site eşitlemesi yine dar; kart sorunu söyler
      const { env } = await import('../server/env');
      const anahtar = env.lafmaliyetToken;
      env.lafmaliyetToken = '';
      try {
        site.panelActive.set(latte.siteMenuId!, true);
        const kopuk = await runMenuSync({ apply: true, force: true });
        expect(kopuk.result).toEqual({ created: 0, updated: 1, deactivated: 0, reactivated: 1, removed: 0, restored: 0 });
        const son = urunler();
        expect(son).toHaveLength(once.length);
        for (const p of once) expect(alanlar(son.find((x) => x.id === p.id)!)).toEqual(alanlar(p));
        expect(kategoriler()).toBe(katOnce);
        expect(await kart()).toMatchObject({ bagli: false, kip: 'panel' });
        expect((await kart()).kipHata).toMatch(/^Menünün kaynağı Asil yönetim paneli ama panel bağlantısı eksik/);
        // K4b: kayıttaki kip `panel` kaldıkça panel ürünleri kasada kilitli (bağlantı dönünce panel eşitlemesi kasadaki
        // değişikliği ezer, kasada silineni yeniden açardı)
        expect(await h.ok<{ panelUrunleriKasada: boolean }>('patron', 'GET', '/admin/menu')).toMatchObject({ panelUrunleriKasada: false });
        const panelUrunu = urunler().find((p) => p.extSource === 'panel')!;
        expect(await h.call('patron', 'PATCH', `/admin/products/${panelUrunu.id}`, { price: 1 })).toMatchObject({ status: 409, json: { code: 'synced_field' } });
        expect(await h.call('patron', 'DELETE', `/admin/products/${panelUrunu.id}`)).toMatchObject({ status: 409, json: { code: 'synced_field' } });
        // Menüyü yenile düğmesi yerinde (bağlantı kopuk: panel çekilmez, site dar eşitlenir)
        expect((await h.ok<{ integrations: { menuYenile?: boolean } }>('kasa', 'GET', '/bootstrap')).integrations.menuYenile).toBe(true);
        // Geri dönüş bağlantısız da çalışır (yalnız kasada ters etiketleme)
        await h.ok('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
        expect(urunler().filter((p) => p.extSource === 'panel')).toEqual([]);
      } finally {
        env.lafmaliyetToken = anahtar;
      }
    } finally {
      site.panelExtra = [];
    }
  });
});

describe('geri dönüşten sonra site menüsü', () => {
  it('gün kapalıyken siteye istek gitmez, gün açılınca bir kez; gün açıkken hemen bir kez', async () => {
    expect(await pm.siteyiYenidenAl(Date.now())).toBe('gun-acilinca');
    expect(jobs.menuSyncDirty()).toBe(true);
    expect(site.calls).toEqual([]);
    jobs.resetMenuScheduler();
    await gunAc();
    const once = process.env.ASILPOS_NO_JOBS;
    process.env.ASILPOS_NO_JOBS = '0';
    try {
      expect(await pm.siteyiYenidenAl(Date.now())).toBe('hemen');
    } finally {
      process.env.ASILPOS_NO_JOBS = once;
    }
    expect(jobs.menuSyncDirty()).toBe(false);
    expect(site.count('GET /api/mobile/v1/menu')).toBe(1);
    expect(site.menuRequests[0]!.ifNoneMatch).toBeNull();
    gunKapat();
  });

  it('K4b: otomatik menü eşitleme kapalıyken geri dönüşten sonra kart elle eşitlemeyi önerir; eşitlenince öneri kalkar', async () => {
    await karmaKasa();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect((await kart()).siteOnerisi).toBeNull();
    settings.updateSettings({ menuAutoSync: false });
    try {
      // Gece geri dönüş: siteye istek yok, site menüsü gün açılınca otomatik eşitlemeyle gelirdi (kapalı)
      const istek = site.calls.length;
      await h.ok('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
      expect(site.calls.length).toBe(istek);
      expect((await kart()).siteOnerisi).toBe(pm.SITE_ONERISI);
      // Otomatik eşitleme açıkken öneri yok (gün açılınca kendisi eşitler)
      settings.updateSettings({ menuAutoSync: true });
      expect((await kart()).siteOnerisi).toBeNull();
      settings.updateSettings({ menuAutoSync: false });
      // Elle eşitleme ("Şimdi eşitle") öneriyi kaldırır
      await h.ok('patron', 'POST', '/sync/menu/apply');
      expect((await kart()).siteOnerisi).toBeNull();
    } finally {
      settings.updateSettings({ menuAutoSync: true });
    }
  });
});

describe('Menüyü yenile panel kipinde (K8)', () => {
  it('panel kipinde panelin menüsünü de çeker ve uygular; sitesi olmayan panel kipindeki kasada da düğme var', async () => {
    await karmaKasa();
    await h.ok('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron });
    expect(pm.panelMenuKipi()).toBe('panel');
    const { resetMenuYenile } = await import('../server/sync/menu-yenile');
    resetMenuYenile();
    // Panelde Latte'nin fiyatı değişti
    const latte = urunler().find((p) => p.extSource === 'panel' && p.name === 'Latte')!;
    panel.degistir((p) => (p.items = (p.items as SahteKalem[]).map((k) => (k.id === latte.extId ? { ...k, priceMinor: k.priceMinor + 500, rev: k.rev + 1 } : k))));
    const istek = panel.menuIstekleri().length;
    const r = await h.ok<{ panel?: { durum: string; degisiklik: number }; site?: { durum: string }; metin: string }>('kasa', 'POST', '/sync/menu/refresh');
    expect(panel.menuIstekleri().length).toBe(istek + 1);
    expect(r.panel).toMatchObject({ durum: 'uygulandi' });
    expect(r.site?.durum).toMatch(/^(uygulandi|degismedi)$/);
    expect(urunler().find((p) => p.id === latte.id)!.price).toBe(latte.price + 500);
    expect(r.metin).toMatch(/^Menü yenilendi: \d+ değişiklik\.$/);
    // Açılış verisi düğmeyi açar; site bağlantısı olmayan panel kipindeki kasada da
    const boot = async () => (await h.ok<{ integrations: { menuYenile?: boolean } }>('kasa', 'GET', '/bootstrap')).integrations;
    expect((await boot()).menuYenile).toBe(true);
    const { env } = await import('../server/env');
    const url = env.laffogatoUrl;
    env.laffogatoUrl = '';
    try {
      expect((await boot()).menuYenile).toBe(true);
      // Kip `site` ve site yok: alan hiç yok (açılış verisi bugünkü gibi)
      await h.ok('patron', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron });
      panel.degistir((p) => (p.kaynak = 'site'));
      await baglanti.pullConnections();
      expect(pm.panelMenuKipi()).toBe('site');
      expect('menuYenile' in (await boot())).toBe(false);
    } finally {
      env.laffogatoUrl = url;
    }
  });
});

describe('K2 notu (b): kip site iken panelden gelmiş ürün kasada düzenlenir', () => {
  it('karma ve panel kipinde kilitli; panel şubeyi siteye alınca ad, fiyat ve kaldırma açılır', async () => {
    await karmaKasa('karma');
    await gunAc();
    panel.degistir((p) => p.items.push(kalem('2004', 'Etkinlik bileti', 25000, { category: 'pc-14' })));
    panel.categories = [...temizKategoriler, { key: 'pc-14', name: 'Etkinlik', sort: 40 }];
    panel.degistir(() => undefined);
    await baglanti.pullConnections();
    expect(await pm.onPanelMenuDayOpened({ now: saat() })).toMatchObject({ durum: 'uygulandi' });
    const bilet = urunler().find((p) => p.extSource === 'panel' && p.extId === '2004')!;
    expect(await h.call('patron', 'PATCH', `/admin/products/${bilet.id}`, { price: 30000 })).toMatchObject({ status: 409, json: { code: 'synced_field' } });
    expect(await h.ok<{ panelUrunleriKasada: boolean }>('patron', 'GET', '/admin/menu')).toMatchObject({ panelUrunleriKasada: false });

    panel.degistir((p) => (p.kaynak = 'site'));
    await baglanti.pullConnections();
    expect(pm.panelMenuKipi()).toBe('site');
    expect(await h.ok<{ panelUrunleriKasada: boolean }>('patron', 'GET', '/admin/menu')).toMatchObject({ panelUrunleriKasada: true });
    await h.ok('patron', 'PATCH', `/admin/products/${bilet.id}`, { price: 30000, name: 'Etkinlik girişi', isService: true });
    expect(urunler().find((p) => p.id === bilet.id)).toMatchObject({ price: 30000, name: 'Etkinlik girişi', isService: true, extSource: 'panel' });
    // Siteden gelen ürün kilitli kalır
    const latte = urunler().find((p) => p.name === 'Latte')!;
    expect(await h.call('patron', 'PATCH', `/admin/products/${latte.id}`, { price: 1 })).toMatchObject({ status: 409, json: { code: 'synced_field' } });
    // Kaldırma da açık (hiç satılmamış: silinir)
    await h.ok('patron', 'DELETE', `/admin/products/${bilet.id}`);
    expect(urunler().find((p) => p.id === bilet.id)).toBeUndefined();
    gunKapat();
    // Ekran da aynı kuralı izler
    const page = readFileSync(join(__dirname, '../src/pages/admin/MenuAdmin.tsx'), 'utf8');
    expect(page).toContain("const fromPanel = product?.extSource === 'panel' && !panelUrunleriKasada;");
  });
});

describe('belgeler', () => {
  it('geçiş ve geri dönüş yolu belgede', () => {
    const doc = readFileSync(join(__dirname, '../docs/03-ENTEGRASYON.md'), 'utf8');
    expect(doc).toContain('## 4f. Panele geçiş (K4)');
    expect(doc).toContain('Yedekten geri yükleme');
    const kalanlar = readFileSync(join(__dirname, '../docs/KALANLAR.md'), 'utf8');
    expect(kalanlar).toContain('panele geçiş: kuru çalıştırma raporu, yeniden etiketleme, yedek ve geri dönüş');
    // Kip site iken: menü ucuna istek yok (kural değişmedi)
    const kod = readFileSync(join(__dirname, '../server/sync/panel-menu.ts'), 'utf8');
    expect(kod).not.toMatch(/setInterval/);
  });
});
