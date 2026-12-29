import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Dil, etkinDiliKur } from '@shared/dil';
import type { StokBekleyenBelgeDTO, StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import { type Harness, PINS, startApp } from './harness';
import { PANEL_ADRESI, type SahteMenuPaneli, sahteMenuPaneli } from './sahte-panel-menu';

/**
 * Ürünü kasada olmayan belge beklerken ürün listesinin elle yenilenmesi (docs/03-ENTEGRASYON.md §4l "Sıklık"; Yönetim › Stok ›
 * "Panelden belgeleri al" ve "Ürünleri yenile"): önce belge listesi, ürünü eksik belge varsa "Menüyü yenile"nin yoluyla ürün
 * listesi, sonra aynı basışta belge yeniden. Gün hep kapalıdır. Ürünü eksik belge yoksa ürün listesine istek gitmez; ekranın
 * açılışı, zamanlayıcı ve bağlantı sorusu da ürün listesini istemez (AGENTS.md kural 6)
 */
const ANAHTAR = 'm'.repeat(44);
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod', 'stok'] };
const KATEGORI = 'rk-2c0ba0223b0d4456';
const DK = 60_000;
const kalem = (no: number, ek: Record<string, unknown> = {}) => ({
  id: `r${no}`, rev: 1, name: `Örnek ürün ${no}`, category: KATEGORI, kdv: 16, priceMinor: 100_000, priceMinorL: 0, onMenu: true, sort: 0, image: null, siteMenuId: null, updatedAt: '2026-12-14T09:12:00.000Z', barcode: `6000000000${no}`, birim: 'adet', taxCode: 'B', ...ek,
});

let h: Harness;
let menu: SahteMenuPaneli;
let client: typeof import('../server/db/client');
let sb: typeof import('../server/sync/stok-belgesi');
let pm: typeof import('../server/sync/panel-menu');
let bd: typeof import('../server/sync/baglanti-dagitim');
let ayar: typeof import('../server/lib/settings');

/** Panelin stok ucu: belgeler, işaret ve hata (`sayfa2`: liste iki sayfa, ikincisi söz tutulunca gelir); ürün listesi `menu`'de. `yollar` gelen istekler, sırasıyla */
const stok = { isaret: 0, belgeler: [] as unknown[], hata: null as Response | null, sayfa2: null as Promise<void> | null };
let yollar: string[] = [];
let gunSayaci = 0;
let simdi = Date.parse('2026-12-10T20:00:00Z');

async function sahtePanel(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.origin !== PANEL_ADRESI) throw new Error(`beklenmeyen adres ${url.origin}`);
  const yol = url.pathname.replace('/api/panel/pos/', '');
  yollar.push(yol);
  const an = new Date().toISOString();
  if (yol === 'menu') return menu.fetch(input as never, init);
  if (yol === 'baglanti') return Response.json({ ok: true, surum: '', baglanti: {}, menu: { isaret: menu.isaret(), kaynak: menu.kaynak }, stok: { isaret: String(stok.isaret), v: 1 } });
  if (yol === 'stok/belgeler') {
    const sonraki = url.searchParams.has('devam');
    const devam = stok.sayfa2 && !sonraki ? { devam: 'p1' } : {};
    if (sonraki) await stok.sayfa2;
    return stok.hata?.clone() ?? Response.json({ v: 1, sube: 'marina', simdi: an, isaret: String(stok.isaret), belgeler: sonraki ? [] : stok.belgeler, acik: [], ...devam });
  }
  return Response.json({ ok: true, simdi: an, tekrar: false });
}
const say = (yol: string) => yollar.filter((x) => x === yol).length;
/** Belge listesi ve ürün listesi istekleri, geldikleri sırayla */
const sira = () => yollar.filter((x) => x === 'menu' || x === 'stok/belgeler').map((x) => (x === 'menu' ? 'urunler' : 'belgeler'));

const malKabul = (id: number, ...urunler: number[]) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date(simdi - 10 * DK).toISOString(), onaylayan: 'Onaylayan', satirlar: urunler.map((no) => [no, `6000000000${no}`, null, 5]) });
const sayim = (id: number, no: number) => ({ id, surum: 1, tur: 'sayim', durum: 'kasada', kapsam: 'tam', acilis: false, bitti: new Date(simdi - DK).toISOString(), satirlar: [[no, `6000000000${no}`, null, 4, simdi - 2 * DK, simdi - 2 * DK]] });
const uygulandi = (id: number) => client.db.select().from(client.schema.stockDocsApplied).all().some((b) => b.panelDocId === id);
const bakiye = (no: number) => {
  const p = client.db.select().from(client.schema.products).all().find((x) => x.extId === `r${no}`);
  return client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === p?.id)?.qty ?? 0;
};
const ilerle = (ms: number) => vi.setSystemTime((simdi += ms));
const al = (kim = 'mudur') => h.ok<StokBelgeDurumuDTO>(kim, 'POST', '/stock/belgeler/al');
const yenile = (kim = 'mudur') => h.ok<StokBelgeDurumuDTO>(kim, 'POST', '/stock/belgeler/urunler');
const neden = (d: StokBelgeDurumuDTO) => d.bekleyenler.map((b) => [b.belge, b.neden, b.sayi]);
/** Panelde belgeler değişti; kasa henüz sormadı */
const panelde = (...belgeler: unknown[]) => {
  stok.belgeler = belgeler;
  stok.isaret++;
};
const satista = (...nolar: number[]) => menu.degistir((p) => (p.items = nolar.map((no) => kalem(no))));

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

/** Her deneme kendi gecesinde: gün kapalı, kasada 1 numaralı ürün var, iki elle aralık da geçmiş */
beforeEach(async () => {
  ilerle(24 * 60 * DK);
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  Object.assign(menu, { ag: false, zorla: null, kaynak: 'panel' });
  stok.hata = null;
  ayar.setSyncState('panel.menu', { kip: 'panel', kipAt: simdi, alan: true, istenen: 'panel' });
  satista(1);
  // Önceki denemenin ürünleri ikinci çekimde menüden kalkar
  await pm.panelMenuEsitle({ now: simdi - 4 * DK });
  await pm.panelMenuEsitle({ now: simdi - 2 * DK });
  panelde();
  await bd.pullConnections();
  await sb.stokBelgeTuru({ neden: 'soru' });
  expect(neden(await h.ok('mudur', 'GET', '/stock/belgeler'))).toEqual([]);
  expect(client.db.select().from(client.schema.businessDays).all().filter((d) => !d.closedAt)).toEqual([]);
  yollar = [];
  gunSayaci++;
});
/** Denemenin kendi belge ve ürün numarası */
const no = (n: number) => gunSayaci * 100 + n;

describe('Panelden belgeleri al', () => {
  it('ürünü kasada olmayan belgeyi getiren basış ürünleri de yeniler ve belgeyi aynı basışta işler; onu bekleyen sayımın sonucu da gider', async () => {
    satista(1, no(11), no(12));
    panelde(malKabul(no(1), no(11), no(12)), sayim(no(2), 1));
    const d = await al();
    expect(sira()).toEqual(['belgeler', 'urunler', 'belgeler']);
    expect(d.urunler).toEqual({ durum: 'yenilendi', islenen: [no(1)], kalan: [] });
    expect(d.bekleyenler).toEqual([]);
    expect(uygulandi(no(1))).toBe(true);
    expect([bakiye(no(11)), bakiye(no(12))]).toEqual([5, 5]);
    await sb.stokBelgeKuyrugunuGonder();
    expect(yollar).toContain('stok/belge/sonuc');
    // Yenileyenin denetim kaydı "Menüyü yenile"ninki
    expect(client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === 'menu.refresh').at(-1)!.message).toMatch(/menüyü yeniledi: \d+ değişiklik$/);
  });

  it('ürünü eksik belge yoksa ürün listesine istek gitmez: belge yokken, belge işlenirken ve başka nedenle bekleyen belgede', async () => {
    await al();
    ilerle(31_000);
    panelde(malKabul(no(1), 1));
    expect((await al()).bekleyenler).toEqual([]);
    ilerle(31_000);
    panelde({ ...malKabul(no(2), 1), tur: 'bilinmeyen' });
    const d = await al();
    expect(neden(d)).toEqual([[no(2), 'seviye', null]]);
    expect(d).not.toHaveProperty('urunler');
    expect(sira()).toEqual(['belgeler', 'belgeler', 'belgeler']);
  });

  it('kendiliğinden hiçbir yol ürün listesini istemez: ekranın açılışı, bağlantı sorusu, zamanlayıcı ve ürün eksikken gelen belge', async () => {
    satista(1, no(11));
    panelde(malKabul(no(1), no(11)));
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    await h.ok('mudur', 'GET', '/stock/belgeler?ekran=1');
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    ilerle(61_000);
    const d = await h.ok<StokBelgeDurumuDTO>('mudur', 'GET', '/stock/belgeler?ekran=1');
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    expect(neden(d)).toEqual([[no(1), 'urun_yok', 1]]);
    expect(say('menu')).toBe(0);
  });

  it('ürün yenilemeden sonra da yoksa belge bekler; değişmeyen listeden sonra belge listesi yeniden istenmez', async () => {
    panelde(malKabul(no(1), 1, no(11), no(12)));
    const d = await al();
    expect(d.urunler).toEqual({ durum: 'yenilendi', islenen: [], kalan: [no(1)] });
    expect(neden(d)).toEqual([[no(1), 'urun_yok', 2]]);
    expect(sira()).toEqual(['belgeler', 'urunler']);
  });

  it('ürün listesi 60 saniyede bir: erken basış belgeleri alır, ürünleri istemez, kalan süreyi söyler', async () => {
    panelde(malKabul(no(1), no(11)));
    await al();
    ilerle(35_000);
    satista(1, no(11));
    const d = await al();
    expect(d.hata).toBeNull();
    expect(d.urunler).toEqual({ durum: 'bekle', bekleMs: 25_000 });
    expect(neden(d)).toEqual([[no(1), 'urun_yok', 1]]);
    expect(sira()).toEqual(['belgeler', 'urunler', 'belgeler']);
    ilerle(31_000);
    expect((await al()).urunler).toEqual({ durum: 'yenilendi', islenen: [no(1)], kalan: [] });
  });

  it('kendiliğinden yeni çekilmiş liste de sayılır; kasanın saati geri alındıysa beklenmez', async () => {
    await pm.panelMenuEsitle();
    yollar = [];
    ilerle(20_000);
    satista(1, no(11));
    panelde(malKabul(no(1), no(11)));
    expect((await al()).urunler).toEqual({ durum: 'bekle', bekleMs: 40_000 });
    ilerle(-60 * DK);
    expect((await al()).urunler).toMatchObject({ durum: 'yenilendi', islenen: [no(1)] });
    ilerle(60 * DK);
  });

  it('panelin Retry-After süresi dolana kadar ürün listesi yeniden istenmez', async () => {
    panelde(malKabul(no(1), no(11)));
    menu.zorla = { status: 429, body: { error: 'rate_limited' }, headers: { 'retry-after': '300' } };
    expect((await al()).urunler).toMatchObject({ durum: 'hata' });
    menu.zorla = null;
    satista(1, no(11));
    ilerle(120_000);
    expect((await al()).urunler).toEqual({ durum: 'bekle', bekleMs: 180_000 });
    expect(say('menu')).toBe(1);
    ilerle(180_000);
    expect((await al()).urunler).toMatchObject({ durum: 'yenilendi', islenen: [no(1)] });
  });

  it.each([
    ['ağ yok', () => (menu.ag = true), /^Asil yönetim paneline ulaşılamadı/],
    ['panel 500 veriyor', () => (menu.zorla = { status: 500, body: { error: 'server_error' } }), /^Asil yönetim paneli şu an yanıt vermiyor \(HTTP 500\)/],
    ['ürün ucu yok', () => (menu.zorla = { status: 404 }), /^Asil yönetim paneli menü göndermiyor/],
  ])('ürünler alınamazsa belgeler yine alınmış sayılır ve neden döner: %s', async (_ad, boz, metin) => {
    satista(1, no(11));
    panelde(malKabul(no(1), no(11)), malKabul(no(2), 1));
    boz();
    const d = await al();
    expect(d.hata).toBeNull();
    expect(d.sonBasari).toBe(simdi);
    expect(d.urunler).toEqual({ durum: 'hata', hata: expect.stringMatching(metin) });
    expect(uygulandi(no(2))).toBe(true);
    expect(neden(d)).toEqual([[no(1), 'urun_yok', 1]]);
    expect(sira()).toEqual(['belgeler', 'urunler']);
  });

  it('belge listesi alınamazsa eski bekleyen belge için ürün listesi istenmez', async () => {
    satista(1, no(11));
    panelde(malKabul(no(1), no(11)));
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    stok.hata = Response.json({ error: 'unauthorized' }, { status: 401 });
    const d = await al();
    expect(d.hata).toBeTruthy();
    expect(d).not.toHaveProperty('urunler');
    expect(say('menu')).toBe(0);
  });

  it('menü kipi site iken ve site bağlı değilken yenilenecek liste yok: belge bekler, istek gitmez', async () => {
    satista(1, no(11));
    panelde(malKabul(no(1), no(11)));
    ayar.setSyncState('panel.menu', { kip: 'site', alan: true });
    const d = await al();
    expect(neden(d)).toEqual([[no(1), 'urun_yok', 1]]);
    expect(d).not.toHaveProperty('urunler');
    ilerle(61_000);
    expect(await h.call('mudur', 'POST', '/stock/belgeler/urunler')).toMatchObject({ status: 409, json: { code: 'menu_bagli_degil' } });
    expect(say('menu')).toBe(0);
  });
});

describe('Ürünleri yenile', () => {
  /** Belge zamanlayıcıyla geldi ve ürünü eksik diye bekliyor */
  async function bekleyen(...urunler: number[]) {
    panelde(malKabul(no(1), ...urunler));
    await bd.pullConnections();
    await sb.stokBelgeTuru({ neden: 'soru' });
    yollar = [];
  }

  it('ürünleri yeniler ve belgeyi yeniden dener; "Panelden belgeleri al"ın 30 saniyesine bakmaz', async () => {
    await bekleyen(no(11));
    await h.ok('mudur', 'GET', '/stock/belgeler');
    ayar.setSyncState('stok.belgeler', { ...ayar.getSyncState<Record<string, unknown>>('stok.belgeler'), sonElle: simdi });
    satista(1, no(11));
    const d = await yenile();
    expect(d.urunler).toEqual({ durum: 'yenilendi', islenen: [no(1)], kalan: [] });
    expect(bakiye(no(11))).toBe(5);
    expect(sira()).toEqual(['urunler', 'belgeler']);
  });

  it('ürün kasaya daha önce indiyse liste değişmese de belge yeniden denenir', async () => {
    await bekleyen(no(11));
    satista(1, no(11));
    // Ürün indi ama belgenin yeniden denemesi panele ulaşamadı
    stok.hata = new Response(null, { status: 500 });
    await pm.panelMenuEsitle();
    await vi.waitFor(() => expect(say('stok/belgeler')).toBe(1));
    await sb.stokBelgeTuru({ neden: 'zamanlayici' });
    stok.hata = null;
    ilerle(61_000);
    yollar = [];
    const d = await yenile();
    expect(d.urunler).toEqual({ durum: 'yenilendi', islenen: [no(1)], kalan: [] });
    expect(sira()).toEqual(['urunler', 'belgeler']);
  });

  it('ürünler inmeden önce başlamış tur belgeyi eski ürünlerle bıraktıysa belge o tur bitince yeniden denenir', async () => {
    await bekleyen(no(11));
    satista(1, no(11));
    // Süren tur belgenin sayfasını işledi, ikinci sayfayı bekliyor; ürünler o arada iner
    let sayfa2 = () => {};
    stok.sayfa2 = new Promise<void>((ok) => (sayfa2 = ok));
    const eskiTur = sb.stokBelgeTuru({ neden: 'elle' });
    await vi.waitFor(() => expect(say('stok/belgeler')).toBe(2));
    const istek = yenile();
    await vi.waitFor(() => expect(client.db.select().from(client.schema.products).all().some((p) => p.extId === `r${no(11)}`)).toBe(true));
    stok.sayfa2 = null;
    sayfa2();
    await eskiTur;
    expect((await istek).urunler).toEqual({ durum: 'yenilendi', islenen: [no(1)], kalan: [] });
    expect(sira()).toEqual(['belgeler', 'belgeler', 'urunler', 'belgeler']);
  });

  it('erken basışta hiçbir istek gitmez, kalan süre döner; bekleyen belge kalmadıysa da istek gitmez', async () => {
    await bekleyen(no(11));
    await yenile();
    yollar = [];
    ilerle(10_000);
    expect((await yenile()).urunler).toEqual({ durum: 'bekle', bekleMs: 50_000 });
    expect(yollar).toEqual([]);
    ilerle(50_000);
    satista(1, no(11));
    await yenile();
    ilerle(61_000);
    yollar = [];
    expect(await yenile()).not.toHaveProperty('urunler');
    expect(yollar).toEqual([]);
  });

  it('stok.yonet ister: müdür ve patron yeniler, kasiyer 403', async () => {
    expect((await h.call('kasa', 'POST', '/stock/belgeler/urunler')).status).toBe(403);
    expect((await h.call('mudur', 'POST', '/stock/belgeler/urunler')).status).toBe(200);
    expect((await h.call('patron', 'POST', '/stock/belgeler/urunler')).status).toBe(200);
  });
});

/** Bekleyen belgenin satırı (src/pages/admin/StokBelgeleri.tsx); basışın sonucu tarayıcıda: e2e/perakende.mjs `urunYenileAkisi` */
describe('ekran', () => {
  const diliKur = async (dil: Dil) => {
    const { useDil } = (await import(/* @vite-ignore */ join(process.cwd(), 'src/lib/dil.ts'))) as { useDil: { setState: (s: { dil: Dil }) => void } };
    etkinDiliKur(dil);
    useDil.setState({ dil });
  };
  afterAll(() => diliKur('tr'));
  const belge = (ek: Partial<StokBekleyenBelgeDTO> = {}): StokBekleyenBelgeDTO => ({ belge: 9, tur: 'mal_kabul', surum: 2, neden: 'urun_yok', sayi: 3, at: simdi, ...ek });
  async function ciz(dil: Dil, bekleyenler: StokBekleyenBelgeDTO[], menuYenile?: true) {
    await diliKur(dil);
    const { StokBelgeleri } = (await import(/* @vite-ignore */ join(process.cwd(), 'src/pages/admin/StokBelgeleri.tsx'))) as { StokBelgeleri: FC<{ onOkut: () => void }> };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const durum: StokBelgeDurumuDTO = { bagli: true, panelStok: true, sonDeneme: simdi, sonBasari: simdi, hata: null, elleKalan: 0, uygulananlar: [], bekleyenler, gidecek: 0, acik: [] };
    qc.setQueryData(['sync', 'stok-belgeler'], durum);
    qc.setQueryData(['bootstrap'], { integrations: { ...(menuYenile ? { menuYenile } : {}) } });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(StokBelgeleri, { onOkut: () => undefined })));
  }

  it('ürünü kasada olmayan belge kaç ürünün eksik olduğunu ve ne yapılacağını söyler, yanında "Ürünleri yenile"', async () => {
    const tr = await ciz('tr', [belge()], true);
    for (const x of ['3 ürün kasada yok', 'Ürünler kendiliğinden gelir, ardından belge işlenir. Acele varsa ürünleri yenileyin', '>Ürünleri yenile<']) expect(tr).toContain(x);
    const en = await ciz('en', [belge()], true);
    for (const x of ['3 products aren’t on this till', 'Products arrive on their own, then the document is posted. In a hurry? Refresh products', '>Refresh products<']) expect(en).toContain(x);
    expect(await ciz('en', [belge({ sayi: 1 })], true)).toContain('1 product isn’t on this till');
  });

  it('ürün listesi yenilenmeyen kasada ve başka nedenle bekleyen belgede düğme yok', async () => {
    const bagsiz = await ciz('tr', [belge()]);
    expect(bagsiz).toContain('Ürün kasaya gelince belge kendiliğinden işlenir');
    expect(bagsiz).not.toContain('Ürünleri yenile');
    expect(await ciz('tr', [belge({ neden: 'onceki_belge', sayi: 1 })], true)).not.toContain('Ürünleri yenile');
  });
});
