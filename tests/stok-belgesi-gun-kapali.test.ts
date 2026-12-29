import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Harness, PINS, startApp } from './harness';
import { PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Ürünü kasada olmayan stok belgesi beklerken gün kapalıyken de ürün listesi (AGENTS.md kural 6'nın istisnası;
 * docs/03-ENTEGRASYON.md §4e "İstek ve tetik"): bağlantı sorusunun menü işareti uygulanandan farklıysa kasa listeyi kendisi
 * çeker, belge kendiliğinden işlenir; mağazada kimse düğmeye basmaz, gün açmaz. İşaret başına bir istek; ürünü eksik belge
 * yokken, kip `site` iken ve stok tutmayan kasada gece bugünkü gibi istek yok
 */
const ANAHTAR = 'm'.repeat(44);
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'stok'] };
const KATEGORI = 'rk-2c0ba0223b0d4456';
const DK = 60_000;
const kalem = (no: number) => ({
  id: `r${no}`, rev: 1, name: `Örnek ürün ${no}`, category: KATEGORI, kdv: 16, priceMinor: 100_000, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: null, updatedAt: '2026-12-14T09:12:00.000Z', barcode: `6000000000${no}`, birim: 'adet', taxCode: 'B',
});

let h: Harness;
let menu: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let pm: typeof import('../server/sync/panel-menu');
let bd: typeof import('../server/sync/baglanti-dagitim');
let ayar: typeof import('../server/lib/settings');

/** Panelin stok ucu: belgeler, işaret, `ag` (liste gelmez) ve `sayfa2` (liste iki sayfa, ikincisi söz tutulunca gelir) */
const stok = { isaret: 0, belgeler: [] as unknown[], ag: false, v: 1, sayfa2: null as Promise<void> | null };
let yollar: string[] = [];
/** Panele giden sayım sonuçlarının gövdeleri; menü yanıtı `menuBekle` tutulunca gelir */
let sonuclar: { belge: number; satirlar: [number, number, number, number][]; kasadaYok: number[] }[] = [];
let menuBekle: Promise<void> | null = null;
let gunSayaci = 0;
let simdi = Date.parse('2026-12-10T20:00:00Z');

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.origin !== PANEL_ADRESI) throw new Error(`beklenmeyen adres ${url.origin}`);
  const yol = url.pathname.replace('/api/panel/pos/', '');
  yollar.push(yol);
  const an = new Date().toISOString();
  if (yol === 'menu') {
    await menuBekle;
    return menu.fetch(input as never, init);
  }
  if (yol === 'stok/belge/sonuc') sonuclar.push(JSON.parse(String(init?.body)));
  if (yol === 'baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, menu: { isaret: menu.isaret(), kaynak: menu.kaynak }, stok: { isaret: String(stok.isaret), v: stok.v } });
  if (yol === 'stok/belgeler') {
    if (stok.ag) throw new TypeError('fetch failed');
    const sonraki = url.searchParams.has('devam');
    const devam = stok.sayfa2 && !sonraki ? { devam: 'p1' } : {};
    if (sonraki) await stok.sayfa2;
    return Response.json({ v: stok.v, ...(stok.v >= 3 ? { depolar: [] } : {}), sube: 'marina', simdi: an, isaret: String(stok.isaret), belgeler: sonraki ? [] : stok.belgeler, acik: [], ...devam });
  }
  return Response.json({ ok: true, simdi: an, tekrar: false });
}
const say = (yol: string) => yollar.filter((x) => x === yol).length;

const malKabul = (id: number, ...urunler: number[]) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date(simdi - 10 * DK).toISOString(), onaylayan: 'Onaylayan', satirlar: urunler.map((no) => [no, `6000000000${no}`, null, 5]) });
const sayim = (id: number, no: number) => ({ id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: new Date(simdi - DK).toISOString(), satirlar: [[no, `6000000000${no}`, null, 4, simdi - 2 * DK, simdi - 2 * DK]] });
const uygulandi = (id: number) => client.db.select().from(client.schema.stockDocsApplied).all().some((b) => b.panelDocId === id);
const bakiye = (no: number) => {
  const p = client.db.select().from(client.schema.products).all().find((x) => x.extId === `r${no}`);
  return client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === p?.id)?.qty ?? 0;
};
const bekleyen = () => (ayar.getSyncState<{ bekleyenler?: { belge: number; neden: string }[] }>('stok.belgeler')?.bekleyenler ?? []).map((b) => [b.belge, b.neden]);
/** Kuyruğa yazılmış sayım sonucunun kasada olmayan ürünleri; sonuç yoksa null */
const sonucKaydi = (belge: number) => (client.db.select().from(client.schema.outbox).all().find((x) => x.dedupeKey === `sonuc:${belge}:1`)?.payload as { govde: { kasadaYok: number[] } } | undefined)?.govde.kasadaYok ?? null;
const ilerle = (ms: number) => vi.setSystemTime((simdi += ms));
/** Arka planda başlayan menü ve belge turları bitene dek */
async function durul() {
  for (let i = 0; i < 3; i++) {
    await pm.panelMenuTurlariBitti();
    await new Promise((r) => setTimeout(r, 10));
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
  }
}
/** Zamanlayıcının on dakikada bir yaptığı bağlantı sorusu, ardından başlattığı turlarla */
async function soru(gecen = 10 * DK) {
  ilerle(gecen);
  await bd.connectionsTick();
  await durul();
}
/** Panelde belgeler değişti; kasa henüz sormadı */
const panelde = (...belgeler: unknown[]) => {
  stok.belgeler = belgeler;
  stok.isaret++;
};
const satista = (...nolar: number[]) => menu.degistir((p) => (p.items = nolar.map(kalem)));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: simdi });
  menu = sahteMenuPaneli({ anahtar: ANAHTAR, kaynak: 'panel', hiz: 100_000 });
  menu.categories = [{ key: KATEGORI, name: 'Örnek bölüm', sort: 1 }];
  vi.stubGlobal('fetch', sahtePanel);
  h = await startApp();
  client = await import('../server/db/client');
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: PANEL_ADRESI, lafmaliyetToken: ANAHTAR, laffogatoUrl: '' });
  ayar = await import('../server/lib/settings');
  ayar.updateSettings({ demoMode: false, okcProvider: 'kapali' });
  sb = await import('../server/sync/stok-belgesi');
  pm = await import('../server/sync/panel-menu');
  bd = await import('../server/sync/baglanti-dagitim');
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(profilHaber(KE)).toBe('uygulandi');
}, 60_000);
afterAll(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  h?.cleanup();
});

/** Her deneme kendi gecesinde: gün kapalı, kasada 1 numaralı ürün var, menü işareti uygulanmış */
beforeEach(async () => {
  ilerle(24 * 60 * DK);
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  Object.assign(menu, { ag: false, zorla: null, kaynak: 'panel' });
  Object.assign(stok, { ag: false, sayfa2: null, v: 1 });
  ayar.setSyncState('panel.menu', { kip: 'panel', kipAt: simdi, alan: true, istenen: 'panel' });
  satista(1);
  await pm.panelMenuEsitle({ now: simdi - 4 * DK });
  await pm.panelMenuEsitle({ now: simdi - 2 * DK });
  panelde();
  await soru(0);
  expect(bekleyen()).toEqual([]);
  expect(client.db.select().from(client.schema.businessDays).all().filter((d) => !d.closedAt)).toEqual([]);
  yollar = [];
  sonuclar = [];
  menuBekle = null;
  gunSayaci++;
});
/** Denemenin kendi belge ve ürün numarası */
const no = (n: number) => gunSayaci * 100 + n;

describe('gün kapalıyken ürünü kasada olmayan belge', () => {
  it('belge bekler; panelde menü değişince ürünler kendiliğinden gelir, mal kabul ve onu bekleyen sayım işlenir; sonraki sorularda yeni istek yok', async () => {
    panelde(malKabul(no(1), no(11), no(12)), sayim(no(2), 1));
    await soru();
    expect(bekleyen()).toEqual([[no(1), 'urun_yok'], [no(2), 'onceki_belge']]);
    expect(say('menu')).toBe(0);

    satista(1, no(11), no(12));
    await soru();
    expect(say('menu')).toBe(1);
    expect(uygulandi(no(1))).toBe(true);
    expect([bakiye(no(11)), bakiye(no(12))]).toEqual([5, 5]);
    expect(bekleyen()).toEqual([]);
    expect(yollar).toContain('stok/belge/sonuc');

    const once = { menu: say('menu'), belgeler: say('stok/belgeler') };
    await soru();
    await soru();
    expect({ menu: say('menu'), belgeler: say('stok/belgeler') }).toEqual(once);
  });

  it('kasa yeniden başlayınca (yeni sürüm) menü ile belge listesi aynı anda çekilir: süren belge turu bitince belge yeniden denenir', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    satista(1, no(11));
    // Yeni derleme: süreç belleği boş, belge listesi bir kez yeniden; ikinci sayfa ürünler uygulandıktan sonra gelir
    pm.resetPanelMenu();
    ayar.setSyncState('stok.belgeler', { ...ayar.getSyncState<object>('stok.belgeler'), islenenBuild: -1 });
    let birak = () => {};
    stok.sayfa2 = new Promise((r) => (birak = r));
    yollar = [];
    ilerle(10 * DK);
    await bd.connectionsTick();
    await pm.panelMenuTurlariBitti();
    await new Promise((r) => setTimeout(r, 20));
    const arada = [say('menu'), uygulandi(no(1))];
    stok.sayfa2 = null;
    birak();
    await durul();
    expect(arada).toEqual([1, false]);
    expect(uygulandi(no(1))).toBe(true);
    expect(bekleyen()).toEqual([]);
    expect(say('menu')).toBe(1);
  });

  it('ürün gelen listede de yoksa işaret başına bir istek; yeni işarette bir kez daha', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    satista(1, no(12));
    await soru();
    await soru();
    await soru();
    expect(say('menu')).toBe(1);
    expect(bekleyen()).toEqual([[no(1), 'urun_yok']]);
    satista(1, no(12), no(11));
    await soru();
    expect(say('menu')).toBe(2);
    expect(uygulandi(no(1))).toBe(true);
  });

  it('istekler arası en az 60 saniye; panele ulaşılamazsa sonraki soruda yeniden', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    menu.ag = true;
    satista(1, no(11));
    await soru();
    expect(say('menu')).toBe(1);
    menu.ag = false;
    await soru(30_000);
    expect([say('menu'), uygulandi(no(1))]).toEqual([1, false]);
    await soru();
    expect([say('menu'), uygulandi(no(1))]).toEqual([2, true]);
  });

  it('ürünler indi ama belge listesi alınamadı: belge listesi bugünkü beklemeyle yeniden istenir, menü istenmez', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    satista(1, no(11));
    stok.ag = true;
    await soru();
    expect([say('menu'), uygulandi(no(1))]).toEqual([1, false]);
    stok.ag = false;
    ilerle(DK);
    await durul();
    expect(uygulandi(no(1))).toBe(false);
    ilerle(DK);
    await durul();
    expect(uygulandi(no(1))).toBe(true);
    expect(say('menu')).toBe(1);
  });

  it('ürünler indi, belge listesi gelmeden bilgisayar kapandı: açılınca ilk soruda belge listesi yeniden istenir', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    satista(1, no(11));
    stok.ag = true;
    await soru();
    stok.ag = false;
    // Kapanan süreç hatayı yazamadı
    ayar.setSyncState('stok.belgeler', { ...ayar.getSyncState<object>('stok.belgeler'), hata: null, hataTuru: null, hataIsaret: null, hataSayisi: 0, sonraki: 0 });
    pm.resetPanelMenu();
    yollar = [];
    await soru();
    expect(uygulandi(no(1))).toBe(true);
    await soru();
    expect([say('menu'), say('stok/belgeler')]).toEqual([0, 1]);
  });
});

describe('biten sayımda kasada olmayan ürün: sonuç hesaplanmadan önce ürün listesi', () => {
  it('gün kapalı, bekleyen belge yok: liste bir kez çekilir, ürün sonuçta sayılır; sonraki sorularda yeni istek yok', async () => {
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    await soru();
    expect([say('menu'), sonuclar.length]).toEqual([1, 1]);
    expect(sonuclar[0]).toMatchObject({ belge: no(1), satirlar: [[no(11), 0, 4, 0]], kasadaYok: [] });
    expect(bekleyen()).toEqual([]);
    yollar = [];
    await soru();
    await soru();
    expect([say('menu'), say('stok/belgeler'), sonuclar.length]).toEqual([0, 0, 1]);
  });

  // Bağlantı sorusu on dakikada bir: ürünü ekleyip sayımı bitirip hemen kasaya bakan, menü işaretinden önce gelir
  it('"Panelden belgeleri al"da kasa yeni menü işaretini duymamış olsa da liste bir kez çekilir, ürün sonuçta sayılır', async () => {
    const bas = () => h.ok('mudur', 'POST', '/stock/belgeler/al');
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    ilerle(2 * DK);
    await bas();
    await durul();
    await sb.stokBelgeKuyrugunuGonder();
    expect(say('menu')).toBe(1);
    expect(sonuclar).toMatchObject([{ belge: no(1), satirlar: [[no(11), 0, 4, 0]], kasadaYok: [] }]);
    ilerle(2 * DK);
    await bas();
    await durul();
    await soru();
    expect([say('menu'), sonuclar.length]).toEqual([1, 1]);
  });

  it('Yönetim › Stok açılınca ürün listesi istenmez: yeni işaret duyulmadıysa sonuç beklemeden gider', async () => {
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    ilerle(2 * DK);
    await h.ok('mudur', 'GET', '/stock/belgeler?ekran=1');
    await durul();
    expect([say('menu'), sonucKaydi(no(1))]).toEqual([0, [no(11)]]);
  });

  it('"Panelden belgeleri al"da son istekten 60 saniye geçmediyse ya da kip site ise sayım için istek yok, sonuç beklemeden gider', async () => {
    await pm.panelMenuEsitle({ now: simdi });
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    yollar = [];
    ilerle(31_000);
    await h.ok('mudur', 'POST', '/stock/belgeler/al');
    await durul();
    expect([say('menu'), sonucKaydi(no(1))]).toEqual([0, [no(11)]]);

    ayar.setSyncState('panel.menu', { ...ayar.getSyncState<object>('panel.menu'), kip: 'site' });
    panelde(sayim(no(2), no(12)));
    ilerle(2 * DK);
    await h.ok('mudur', 'POST', '/stock/belgeler/al');
    await durul();
    expect([say('menu'), sonucKaydi(no(2))]).toEqual([0, [no(12)]]);
  });

  it('sonucu yazılmayacak sayım için ürün istenmez: ürünü eksik mal kabul beklerken Yönetim › Stok açıldıkça istek yok, basınca ürünler o mal kabul için gelir', async () => {
    panelde(malKabul(no(1), no(11)), sayim(no(2), no(12)));
    for (let i = 0; i < 3; i++) {
      ilerle(61_000);
      await h.ok('mudur', 'GET', '/stock/belgeler?ekran=1');
      await durul();
    }
    expect([say('menu'), bekleyen()]).toEqual([0, [[no(1), 'urun_yok'], [no(2), 'onceki_belge']]]);
    for (let i = 1; i <= 2; i++) {
      ilerle(65_000);
      const d = await h.ok<{ urunler: unknown }>('mudur', 'POST', '/stock/belgeler/al');
      expect([d.urunler, say('menu')]).toEqual([{ durum: 'yenilendi', islenen: [], kalan: [no(1)] }, i]);
    }
  });

  it('sayımın deposu kasada yoksa sonucu yazılmaz, ekranın açılışı ürün istemez', async () => {
    // Depolu belge sözleşme seviyesi 3'te: kasa seviyeyi bağlantı sorusundan öğrenir
    stok.v = 3;
    await soru(0);
    panelde({ ...sayim(no(1), no(11)), depo: 77 });
    for (let i = 0; i < 2; i++) {
      ilerle(61_000);
      await h.ok('mudur', 'GET', '/stock/belgeler?ekran=1');
      await durul();
    }
    expect([say('menu'), bekleyen()]).toEqual([0, [[no(1), 'depo_yok']]]);
  });

  it('işaret uygulananla aynıysa istek yok, sonuç bugünkü gibi hemen gider', async () => {
    panelde(sayim(no(1), no(11)));
    await soru();
    expect(say('menu')).toBe(0);
    expect(sonuclar).toMatchObject([{ belge: no(1), satirlar: [], kasadaYok: [no(11)] }]);
  });

  it('ürünü kasada olan sayım için istek yok', async () => {
    satista(1, no(11));
    panelde(sayim(no(1), 1));
    await soru();
    expect([say('menu'), sonuclar.length]).toEqual([0, 1]);
  });

  it('sonucu gitmiş sayım yeniden listelenince, menü işareti değişmiş olsa da istek yok', async () => {
    panelde(sayim(no(1), no(11)));
    await soru();
    expect([say('menu'), sonuclar.length]).toEqual([0, 1]);
    satista(1, no(12));
    stok.isaret++;
    yollar = [];
    await soru();
    expect([say('menu'), say('stok/belgeler'), sonuclar.length]).toEqual([0, 1, 1]);
  });

  for (const [ad, ariza] of [
    ['panel hata verirse', { zorla: { status: 500, body: {} } }],
    ['panele ulaşılamazsa', { ag: true }],
  ] as const)
    it(`${ad} sonuç ürün listesi olmadan hesaplanır, sayım asılı kalmaz ve menü bir daha istenmez`, async () => {
      Object.assign(menu, ariza);
      satista(1, no(11));
      panelde(sayim(no(1), no(11)));
      await soru();
      expect([say('menu'), sonucKaydi(no(1))]).toEqual([1, [no(11)]]);
      Object.assign(menu, { ag: false, zorla: null });
      await soru();
      await soru();
      // İnternet yokken denenmeyen bildirim: dakikalık iş gönderir
      await sb.stokBelgeKuyrugunuGonder();
      expect(say('menu')).toBe(1);
      expect(sonuclar).toMatchObject([{ belge: no(1), kasadaYok: [no(11)] }]);
    });

  it('ürün gelen listede de yoksa bir istek, sonuç bugünkü gibi', async () => {
    satista(1, no(12));
    panelde(sayim(no(1), no(11)));
    await soru();
    await soru();
    expect(say('menu')).toBe(1);
    expect(sonuclar).toMatchObject([{ belge: no(1), kasadaYok: [no(11)] }]);
  });

  it('son istekten 60 saniye geçmediyse ya da panel bekle dediyse istek yok, sonuç beklemeden gider', async () => {
    satista(1, no(11));
    await bd.pullConnections();
    await pm.panelMenuEsitle({ now: simdi });
    satista(1, no(11), no(12));
    panelde(sayim(no(1), no(12)));
    yollar = [];
    await soru(30_000);
    expect(say('menu')).toBe(0);
    expect(sonuclar).toMatchObject([{ belge: no(1), kasadaYok: [no(12)] }]);

    ayar.setSyncState('panel.menu', { ...ayar.getSyncState<object>('panel.menu'), retryAt: simdi + 60 * DK });
    satista(1, no(11), no(12), no(13));
    panelde(sayim(no(2), no(13)));
    await soru();
    expect(say('menu')).toBe(0);
    expect(sonuclar.at(-1)).toMatchObject({ belge: no(2), kasadaYok: [no(13)] });
  });

  it('gün açıkken süren menü çekimi beklenir, ikinci istek gitmez', async () => {
    await h.ok('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
    await durul();
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    let birak = () => {};
    menuBekle = new Promise((r) => (birak = r));
    yollar = [];
    ilerle(10 * DK);
    await bd.connectionsTick();
    await new Promise((r) => setTimeout(r, 30));
    const arada = sonuclar.length;
    birak();
    await durul();
    client.db.update(client.schema.businessDays).set({ closedAt: simdi }).run();
    expect(arada).toBe(0);
    expect(say('menu')).toBe(1);
    expect(sonuclar).toMatchObject([{ belge: no(1), satirlar: [[no(11), 0, 4, 0]], kasadaYok: [] }]);
  });

  it('ürünler alınırken deneme bitirildiyse eski liste işlenmez', async () => {
    satista(1, no(11));
    panelde(sayim(no(1), no(11)));
    let birak = () => {};
    menuBekle = new Promise((r) => (birak = r));
    ilerle(10 * DK);
    await bd.connectionsTick();
    await new Promise((r) => setTimeout(r, 30));
    ayar.setSyncState('stok.belgeler', { ...ayar.getSyncState<object>('stok.belgeler'), sifirlama: 99 });
    birak();
    await durul();
    expect(sonuclar).toEqual([]);
  });
});

describe('gece ek istek gitmez', () => {
  it('ürünü eksik belge yokken: belge yokken, belge işlenmişken ve başka nedenle bekleyen belgede', async () => {
    satista(1, no(11));
    await soru();
    panelde(malKabul(no(1), 1));
    await soru();
    expect(uygulandi(no(1))).toBe(true);
    panelde({ ...malKabul(no(2), 1), tur: 'bilinmeyen' });
    satista(1, no(11), no(12));
    await soru();
    expect(bekleyen()).toEqual([[no(2), 'seviye']]);
    // Belge artık beklerken bir soru daha: işaret hâlâ farklı, istek yine yok
    await soru();
    expect(say('menu')).toBe(0);
  });

  it('kip `site` iken ve stok tutmayan kasada, eskiden kalan bekleyen kaydıyla da', async () => {
    panelde(malKabul(no(1), no(11)));
    await soru();
    satista(1, no(11));
    await bd.pullConnections();
    ilerle(2 * DK);
    expect(pm.panelMenuGerekli()).toBe('isaret');

    const kayit = ayar.getSyncState<object>('panel.menu')!;
    ayar.setSyncState('panel.menu', { ...kayit, kip: 'site' });
    expect(pm.panelMenuGerekli()).toBeNull();
    ayar.setSyncState('panel.menu', kayit);

    // Kafe kasası: uygulanmış mağaza profili yok
    const profil = ayar.getSyncState<object>('panel.profil')!;
    ayar.setSyncState('panel.profil', {});
    expect(pm.panelMenuGerekli()).toBeNull();
    ayar.setSyncState('panel.profil', profil);
    expect(pm.panelMenuGerekli()).toBe('isaret');
  });
});
