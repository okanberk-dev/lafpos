import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { en, etkinDiliKur, tr } from '@shared/dil';
import type { StokDepoDTO, StokHareketleriDTO, StokListesiDTO } from '@shared/types';
import { istanbulParts } from '@shared/time';
import { type Harness, PINS, startApp } from './harness';

/**
 * Yönetim › Stok'un iç depo uçları (stok sözleşmesi seviye 3; server/routes/stok.ts, docs/03-ENTEGRASYON.md §4l):
 * - `GET /api/stock` ve `GET /api/stock/export.csv`'nin isteğe bağlı `depo` sorgusu (`magaza` ya da depo kimliği
 *   1 … 2 147 483 647): yoksa yanıt bugünkü (bütün yerlerin toplamı); `magaza` toplam eksi depolar; kimlik yalnız o depoda
 *   bakiye kaydı olan ürünler, deponun adediyle; bilinmeyen kimlik boş liste; geçersiz değer 422;
 * - `GET /api/stock/depolar`: kasanın bildiği depolar ada göre, arşivdekiler dahil, bakiyesi sıfırdan farklı ürün sayısıyla;
 * - `GET /api/stock/:id/moves`: hareketin `depo` anahtarı yalnız yeri iç depo olan harekette, `dagilim` yalnız ürünün en az
 *   bir depo bakiyesi kaydı varken;
 * - kapı: kafe kasasında hepsi 403 `profil_kapali`, mağazada `stok.yonet` (kasiyer 403), oturumsuz 401;
 * - ekran (src/pages/admin/StokAdmin.tsx): "Yer" seçimi yalnız kasa depo biliyorsa, arşivdeki depo ürünü varsa "(arşiv)"
 *   ekiyle; sorgu `depo`'yu yalnız Tümü değilken taşır; İngilizcesi sözlükten.
 * Defterin kendisi tests/stok-depo.test.ts'te, panel belgesi tests/stok-belgesi-depo.test.ts'te
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;

let h: Harness;
let client: typeof import('../server/db/client');
let stok: typeof import('../server/services/stok');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  stok = await import('../server/services/stok');
  fetchSpy.mockClear();
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const kok = join(import.meta.dirname, '..');

const YENI_YOLLAR = ['/stock/depolar', '/stock?depo=magaza', '/stock?depo=7', '/stock/export.csv?depo=7', '/stock/export.csv?depo=magaza'];

describe('kafe kasasında (profil varsayılan)', () => {
  it('yeni uç ve depo sorgusu 403 profil_kapali (patronda da); depo tabloları boş', async () => {
    for (const kim of ['patron', 'mudur', 'kasa']) {
      for (const yol of YENI_YOLLAR) {
        const r = await h.call<{ code: string; ek: string }>(kim, 'GET', yol);
        expect([r.status, r.json.code, r.json.ek], `${kim} ${yol}`).toEqual([403, 'profil_kapali', 'magazaStok']);
      }
    }
    expect(client.db.select().from(client.schema.stockLocations).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockLocationBalances).all()).toEqual([]);
  });
});

describe('mağaza kasasında (Kenya, stok açık)', () => {
  const ids = { nevresim: '', havlu: '', perde: '', montaj: '' };
  const ARKA = 7;
  const UST = 12;
  /** Panel belgesinin hareketlerini tek işlemde yazar (belge katmanının yaptığı gibi) */
  function yaz(ref: string, satirlar: { productId: string; qty: number; type: 'mal_kabul' | 'transfer'; locationId?: number | null }[]) {
    const now = Date.now();
    client.tx((t) => {
      for (const s of satirlar) stok.belgeHareketiYaz(t, { ...s, ref, effectiveAt: now }, now);
    });
  }
  const liste = (q: string) => h.ok<StokListesiDTO>('mudur', 'GET', `/stock?${q}`);
  const uc = async (q: string) => (await liste(`q=6001234567&${q}`)).satirlar.map((s) => [s.productId, s.qty, s.tracked]);
  const csv = async (q: string) => {
    const r = await h.call<string>('mudur', 'GET', `/stock/export.csv?${q}`);
    expect(r.status, q).toBe(200);
    return { satirlar: r.json.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/), ad: r.headers.get('content-disposition') };
  };

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    const kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kat, kdvRate: 16, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej 200x220', price: 500000, barcode: '6001234567890', sku: 'NV-BEJ-200' });
    ids.havlu = await yeni({ name: 'Havlu Gri 70x140', price: 120000, barcode: '6001234567906', sku: 'HV-GRI-70' });
    ids.perde = await yeni({ name: 'Perde Beyaz 140x260', price: 300000, barcode: '6001234567913', sku: 'PR-BYZ-140' });
    ids.montaj = await yeni({ name: 'Perde montajı', price: 50000, barcode: '6001234567920', isService: true });
  });

  it('depo yokken: depo listesi boş, Mağaza toplamla aynı, geçmişte yer ve dağılım anahtarı yok', async () => {
    expect(await h.ok<{ depolar: StokDepoDTO[] }>('mudur', 'GET', '/stock/depolar')).toEqual({ depolar: [] });
    yaz('901', [{ productId: ids.nevresim, qty: 10, type: 'mal_kabul' }]);
    expect(await uc('')).toEqual([
      [ids.havlu, 0, false],
      [ids.nevresim, 10, true],
      [ids.perde, 0, false],
    ]);
    expect(await uc('depo=magaza')).toEqual(await uc(''));
    const g = await h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${ids.nevresim}/moves`);
    expect('dagilim' in g).toBe(false);
    expect(Object.keys(g.hareketler[0]!)).toEqual(['id', 'qty', 'type', 'at', 'effectiveAt', 'orderNo', 'ref', 'userName']);
  });

  it('depolar: ada göre, arşivdekiler dahil, bakiyesi sıfırdan farklı ürün sayısıyla', async () => {
    const now = Date.now();
    client.tx((t) =>
      stok.depolariYaz(
        t,
        [
          { id: UST, ad: 'Üst kat', kod: null, aktif: false },
          { id: ARKA, ad: 'Arka depo', kod: 'ARKA', aktif: true },
        ],
        now,
      ),
    );
    yaz('902', [{ productId: ids.nevresim, qty: 24, type: 'mal_kabul', locationId: ARKA }]);
    yaz('903', [
      { productId: ids.nevresim, qty: -6, type: 'transfer', locationId: ARKA },
      { productId: ids.nevresim, qty: 6, type: 'transfer', locationId: null },
    ]);
    yaz('904', [
      { productId: ids.havlu, qty: -3, type: 'transfer', locationId: UST },
      { productId: ids.havlu, qty: 3, type: 'transfer', locationId: ARKA },
    ]);
    // Bakiyesi sıfıra inen kayıt ürün sayısına girmez
    yaz('905', [
      { productId: ids.perde, qty: 2, type: 'mal_kabul', locationId: UST },
      { productId: ids.perde, qty: -2, type: 'transfer', locationId: UST },
      { productId: ids.perde, qty: 2, type: 'transfer', locationId: null },
    ]);
    expect(await h.ok<{ depolar: StokDepoDTO[] }>('mudur', 'GET', '/stock/depolar')).toEqual({
      depolar: [
        { id: ARKA, name: 'Arka depo', code: 'ARKA', active: true, urunSayisi: 2 },
        { id: UST, name: 'Üst kat', code: null, active: false, urunSayisi: 1 },
      ],
    });
    // Patron da görür (stok.yonet)
    expect((await h.ok<{ depolar: StokDepoDTO[] }>('patron', 'GET', '/stock/depolar')).depolar).toHaveLength(2);
  });

  it('depo sorgusu yoksa yanıt bugünkü: bütün yerlerin toplamı, servisin depo verilmeyen yanıtıyla bayt bayt aynı', async () => {
    expect(await uc('')).toEqual([
      [ids.havlu, 0, true],
      [ids.nevresim, 34, true],
      [ids.perde, 2, true],
    ]);
    for (const [q, s] of [
      ['', {}],
      ['q=havlu', { ara: 'havlu' }],
      ['durum=biten', { durum: 'biten' }],
      ['durum=az&esik=5&sayfa=0', { durum: 'az', esik: 5 }],
    ] as const) {
      expect(JSON.stringify(await liste(q)), q).toBe(JSON.stringify(stok.stokListesi(client.db, { ...s, sayfa: 0 })));
    }
  });

  it('depo=magaza: toplam eksi depolar, ürün kümesi bugünkü (hizmet yok); süzgeçler gösterilen adette', async () => {
    expect(await uc('depo=magaza')).toEqual([
      [ids.havlu, 0, true],
      [ids.nevresim, 16, true],
      [ids.perde, 2, true],
    ]);
    expect((await liste('depo=magaza')).toplam).toBe((await liste('')).toplam);
    expect((await liste('q=montaj&depo=magaza')).toplam).toBe(0);
    expect((await liste('q=6001234567&depo=magaza&durum=az&esik=16')).satirlar.map((s) => s.productId)).toEqual([ids.nevresim, ids.perde]);
    expect((await liste('q=6001234567&depo=magaza&durum=az&esik=15')).satirlar.map((s) => s.productId)).toEqual([ids.perde]);
    // Okuyucunun tam kodu seçilen yerin adediyle
    expect((await liste('q=NV-BEJ-200&depo=magaza')).tam).toMatchObject({ productId: ids.nevresim, qty: 16 });
  });

  it('depo kimliği: yalnız o depoda kaydı olanlar, deponun adediyle; bilinmeyen depo boş; durum deponun adedinde', async () => {
    const arka = await liste(`depo=${ARKA}`);
    expect(arka.satirlar.map((s) => [s.productId, s.qty, s.tracked])).toEqual([
      [ids.havlu, 3, true],
      [ids.nevresim, 18, true],
    ]);
    expect([arka.toplam, arka.sayfa, arka.sayfaBoyu]).toEqual([2, 0, 50]);
    // Bakiyesi sıfıra inen kayıt listede kalır (biten), deponun ürün sayısına girmez
    expect((await liste(`depo=${UST}`)).satirlar.map((s) => [s.productId, s.qty])).toEqual([
      [ids.havlu, -3],
      [ids.perde, 0],
    ]);
    expect((await liste(`depo=${UST}&durum=eksi`)).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect((await liste(`depo=${UST}&durum=biten`)).satirlar.map((s) => s.productId)).toEqual([ids.perde]);
    expect((await liste(`depo=${ARKA}&durum=az&esik=3`)).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect((await liste(`depo=${ARKA}&q=nv-bej`)).satirlar.map((s) => s.productId)).toEqual([ids.nevresim]);
    // Okutulan ürün seçilen depoda yoksa da gelir (ekran geçmişini açar), o depoda adet 0 ve izlenmiyor; liste boş kalır
    expect(await liste(`depo=${ARKA}&q=6001234567913`)).toEqual({
      satirlar: [],
      toplam: 0,
      tam: { productId: ids.perde, name: 'Perde Beyaz 140x260', barcode: '6001234567913', sku: 'PR-BYZ-140', onSale: true, qty: 0, tracked: false, updatedAt: null },
      sayfa: 0,
      sayfaBoyu: 50,
    });
    expect((await liste(`depo=${UST}&q=nv-bej-200&durum=biten`)).tam).toMatchObject({ productId: ids.nevresim, qty: 0, tracked: false });
    // Hizmet ve hiçbir ürünün kodu olmayan metin yine boş (ekran "hiçbir ürünün barkodu değil" der)
    expect((await liste(`depo=${ARKA}&q=6001234567920`)).tam).toBeNull();
    expect((await liste(`depo=${ARKA}&q=6001234567999`)).tam).toBeNull();
    expect(await liste('depo=999')).toEqual({ satirlar: [], toplam: 0, tam: null, sayfa: 0, sayfaBoyu: 50 });
    expect((await liste('depo=2147483647')).toplam).toBe(0);
  });

  it('geçersiz depo 422 (liste ve CSV)', async () => {
    for (const q of ['depo=', 'depo=0', 'depo=-1', 'depo=1.5', 'depo=abc', 'depo=MAGAZA', 'depo=tumu', 'depo=2147483648']) {
      for (const yol of ['/stock', '/stock/export.csv']) {
        const r = await h.call<{ code: string }>('mudur', 'GET', `${yol}?${q}`);
        expect([r.status, r.json.code], `${yol}?${q}`).toEqual([422, 'validation']);
      }
    }
  });

  it('CSV: seçilen yerin satırları ve adedi, sütunlar ve dosya adı aynı', async () => {
    const gun = istanbulParts(Date.now()).date;
    const tumu = await csv('q=6001234567');
    const arka = await csv(`q=6001234567&depo=${ARKA}`);
    expect(arka.satirlar[0]).toBe(tumu.satirlar[0]);
    expect(arka.satirlar[0]).toBe('Product,Barcode,SKU,On hand,Last movement');
    expect(arka.ad).toBe(`attachment; filename="asilpos-stock-${gun}.csv"`);
    expect(arka.satirlar.slice(1).map((s) => s.split(',').slice(0, 4))).toEqual([
      ['Havlu Gri 70x140', '6001234567906', 'HV-GRI-70', '3'],
      ['Nevresim takımı Bej 200x220', '6001234567890', 'NV-BEJ-200', '18'],
    ]);
    const magaza = await csv('q=6001234567&depo=magaza');
    expect(magaza.satirlar.slice(1).map((s) => s.split(',').slice(0, 4))).toEqual([
      ['Havlu Gri 70x140', '6001234567906', 'HV-GRI-70', '0'],
      ['Nevresim takımı Bej 200x220', '6001234567890', 'NV-BEJ-200', '16'],
      ['Perde Beyaz 140x260', '6001234567913', 'PR-BYZ-140', '2'],
    ]);
    expect((await csv(`depo=${UST}&durum=eksi`)).satirlar.slice(1).map((s) => s.split(',')[0])).toEqual(['Havlu Gri 70x140']);
    expect((await csv('depo=999')).satirlar).toEqual(['Product,Barcode,SKU,On hand,Last movement']);
    // Süzgeçsiz CSV bugünkü gibi toplamla
    expect(tumu.satirlar.find((s) => s.startsWith('Nevresim'))?.split(',')[3]).toBe('34');
  });

  it('hareket geçmişi: `depo` yalnız depodaki harekette, `dagilim` yalnız depo kaydı olan üründe', async () => {
    const g = await h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${ids.nevresim}/moves`);
    expect(g.urun.qty).toBe(34);
    expect(g.hareketler.map((m) => [m.type, m.qty, m.ref, m.depo ?? null])).toEqual([
      ['transfer', 6, '903', null],
      ['transfer', -6, '903', { id: ARKA, name: 'Arka depo' }],
      ['mal_kabul', 24, '902', { id: ARKA, name: 'Arka depo' }],
      ['mal_kabul', 10, '901', null],
    ]);
    expect(g.hareketler.filter((m) => m.depo === undefined).every((m) => !('depo' in m))).toBe(true);
    expect(g.dagilim).toEqual({ magaza: 16, depolar: [{ id: ARKA, name: 'Arka depo', qty: 18 }] });
    expect((await h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${ids.havlu}/moves`)).dagilim).toEqual({
      magaza: 0,
      depolar: [
        { id: ARKA, name: 'Arka depo', qty: 3 },
        { id: UST, name: 'Üst kat', qty: -3 },
      ],
    });
    // Depo kaydı sıfır olsa da dağılım yazılır (kayıt var)
    expect((await h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${ids.perde}/moves`)).dagilim).toEqual({ magaza: 2, depolar: [{ id: UST, name: 'Üst kat', qty: 0 }] });
    // Hiç depo kaydı olmayan ürün: anahtar yok
    const montaj = await h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${ids.montaj}/moves`);
    expect('dagilim' in montaj).toBe(false);
    expect(montaj.hareketler).toEqual([]);
  });

  it('ürün penceresi: son bilinen yer yalnız biliniyorken, dağılımdan bağımsız; listede ve kalan sayılarda fark yok', async () => {
    const P = client.schema.products;
    const once = await uc('');
    const yaz = (id: string, shelfText: string | null) => client.db.update(P).set({ shelfText }).where(eq(P.id, id)).run();
    const pencere = async (id: string) => h.ok<StokHareketleriDTO>('mudur', 'GET', `/stock/${id}/moves`);
    const [havlu, montaj] = [await pencere(ids.havlu), await pencere(ids.montaj)];
    expect('shelf' in havlu.urun).toBe(false);
    yaz(ids.havlu, 'Raf 3 · Arka depo: R1');
    yaz(ids.montaj, 'Raf 9');
    try {
      expect(await pencere(ids.havlu)).toEqual({ ...havlu, urun: { ...havlu.urun, shelf: 'Raf 3 · Arka depo: R1' } });
      expect(await pencere(ids.montaj)).toEqual({ ...montaj, urun: { ...montaj.urun, shelf: 'Raf 9' } });
      expect(await uc('')).toEqual(once);
      expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock')).satirlar.some((s) => 'shelf' in s)).toBe(false);
    } finally {
      yaz(ids.havlu, null);
      yaz(ids.montaj, null);
    }
  });

  it('yetki: kasiyer 403 forbidden, oturumsuz 401', async () => {
    for (const yol of YENI_YOLLAR) {
      expect((await h.call<{ code: string }>('kasa', 'GET', yol)).json.code, yol).toBe('forbidden');
      expect((await h.call('', 'GET', yol)).status, yol).toBe(401);
    }
  });

  it('panele hiçbir istek gitmedi', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('ekran (Yönetim › Stok)', () => {
  const DEPOLAR: StokDepoDTO[] = [
    { id: 7, name: 'Arka depo', code: 'ARKA', active: true, urunSayisi: 2 },
    { id: 3, name: 'Boş depo', code: null, active: false, urunSayisi: 0 },
    { id: 12, name: 'Üst kat', code: null, active: false, urunSayisi: 1 },
  ];
  const ekran = async () =>
    (await import(/* @vite-ignore */ join(kok, 'src/pages/admin/StokAdmin.tsx'))) as {
      default: FC;
      stokSorgusu: (a: string, s: string, e: number, y?: 'tumu' | 'magaza' | number) => Record<string, string>;
      yerSecenekleri: (d: StokDepoDTO[], y: 'tumu' | 'magaza' | number) => StokDepoDTO[];
    };
  async function ciz(depolar: StokDepoDTO[] | undefined) {
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { default: StokAdmin } = await ekran();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const liste: StokListesiDTO = { satirlar: [{ productId: 'p1', name: 'Pillow', barcode: null, sku: null, onSale: true, qty: 4, tracked: true, updatedAt: null }], toplam: 1, tam: null, sayfa: 0, sayfaBoyu: 50 };
    qc.setQueryData(['stok-defteri', 'liste', '', 'tumu', null], { pages: [liste], pageParams: [0] });
    if (depolar) qc.setQueryData(['stok-defteri', 'depolar'], { depolar });
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(StokAdmin)));
  }
  const secenekler = (html: string) => [...(html.match(/<select[^>]*aria-label="[^"]*"[^>]*>(.*?)<\/select>/)?.[1] ?? '').matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);

  it('ürün penceresinin kutusu: dağılım, son bilinen yer ya da ikisi; ikisi de yoksa kutu yok', async () => {
    const { YerKutusu } = (await import(/* @vite-ignore */ join(kok, 'src/pages/admin/StokAdmin.tsx'))) as unknown as { YerKutusu: FC<{ dagilim?: StokHareketleriDTO['dagilim']; yer?: string }> };
    const kutu = (p: { dagilim?: StokHareketleriDTO['dagilim']; yer?: string }) => renderToStaticMarkup(createElement(YerKutusu, p));
    const yazi = (html: string) => html.replaceAll('<!-- -->', '').replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);
    const dagilim = { magaza: 4, depolar: [{ id: 7, name: 'Arka depo', qty: 12 }] };
    expect(kutu({})).toBe('');
    expect(yazi(kutu({ dagilim }))).toEqual(['Yerlere göre', 'Mağaza 4 · Arka depo 12']);
    expect(yazi(kutu({ dagilim, yer: 'Raf 3' }))).toEqual(['Yerlere göre', 'Mağaza 4 · Arka depo 12', 'Son bilinen yeri: Raf 3']);
    expect(yazi(kutu({ yer: 'Raf 3' }))).toEqual(['Son bilinen yeri: Raf 3']);
  });

  it('sorgu: yer yalnız Tümü değilken; seçenekler etkin depolar ve ürünü olan arşivdekiler', async () => {
    const { stokSorgusu, yerSecenekleri } = await ekran();
    expect(stokSorgusu('', 'tumu', 5)).toEqual({});
    expect(stokSorgusu('', 'tumu', 5, 'tumu')).toEqual({});
    expect(stokSorgusu('', 'tumu', 5, 'magaza')).toEqual({ depo: 'magaza' });
    expect(stokSorgusu('pil', 'az', 5, 7)).toEqual({ q: 'pil', durum: 'az', esik: '5', depo: '7' });
    expect(yerSecenekleri(DEPOLAR, 'tumu').map((d) => d.id)).toEqual([7, 12]);
    // Seçili arşivdeki depo boşalsa da seçimde kalır
    expect(yerSecenekleri(DEPOLAR, 3).map((d) => d.id)).toEqual([7, 3, 12]);
    expect(yerSecenekleri([], 'tumu')).toEqual([]);
  });

  it('kasa depo bilmiyorsa "Yer" yok (ekran depolardan önceki gibi); biliyorsa Tümü, Mağaza ve depolar', async () => {
    etkinDiliKur('tr');
    expect(await ciz(undefined)).not.toContain(`aria-label="${tr['stok.yer']}"`);
    expect(await ciz([])).not.toContain(`aria-label="${tr['stok.yer']}"`);
    const html = await ciz(DEPOLAR);
    expect(html).toContain(`aria-label="${tr['stok.yer']}"`);
    expect(secenekler(html)).toEqual(['Tümü', 'Mağaza', 'Arka depo', 'Üst kat (arşiv)']);
    expect(html).toMatch(/<option value="tumu" selected="">/);
  });

  it('İngilizce: Location, All locations, Shop floor, (archived)', async () => {
    const { useDil } = await import(/* @vite-ignore */ join(kok, 'src/lib/dil.ts'));
    etkinDiliKur('en');
    (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'en' });
    try {
      const html = await ciz(DEPOLAR.filter((d) => d.id !== 12).concat({ id: 12, name: 'Upper floor', code: null, active: false, urunSayisi: 1 }));
      expect(html).toContain(`aria-label="${en['stok.yer']}"`);
      expect(secenekler(html)).toEqual(['All locations', 'Shop floor', 'Arka depo', 'Upper floor (archived)']);
      expect(html.replace(/<[^>]+>/g, ' ').replace('Arka depo', '')).not.toMatch(/[çğıöşüÇĞİÖŞÜ₺]/);
    } finally {
      etkinDiliKur('tr');
      (useDil as { setState: (s: { dil: string }) => void }).setState({ dil: 'tr' });
    }
  });
});
