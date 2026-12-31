import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EtiketBelgesiDTO, EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO, EtiketSayisi, RafListesiDTO } from '@shared/etiket-ekrani';
import { IS_ETIKET_EN_COK } from '@shared/etiket';
import type { StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import type { StokListesiDTO } from '@shared/types';
import type { SanalYaziciAyari } from '../server/lib/etiket-kopru';
import { type Harness, PINS, startApp } from './harness';

/**
 * Etiket sayısı satış alanındaki adetten ve panelin belgesinden (server/services/etiket-stok.ts). Kör sayım: adedi yalnız
 * `stok.yonet` görür (Yönetim › Stok'un yetkisi). Etiketi basabilen ama stoğu göremeyen kasiyer adedi bu yoldan da
 * öğrenemez: ne listeden, ne toplamdan, ne hata metninden, ne baskı işinden, ne raf listesinden, ne denetim kaydından
 */

const magaza = (...ek: string[]) => ({
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod', 'mobilpara', 'iade', 'etiket', ...ek],
});

let h: Harness;
let vt: typeof import('../server/db/client');
let stok: typeof import('../server/services/stok');
let kopru: typeof import('../server/lib/etiket-kopru');
let yazici: typeof import('../server/services/etiket-yazici');
let isModulu: typeof import('../server/services/etiket-is');
let sanal: InstanceType<typeof kopru.SanalYazici> | null = null;

const ARKA = 7;
const UST = 12;
const urun = (id: string, o: Partial<typeof vt.schema.products.$inferInsert> = {}) =>
  vt.db.insert(vt.schema.products).values({ id, categoryId: vt.db.select().from(vt.schema.categories).all()[0]!.id, name: `Urun ${id}`, price: 100_000, ...o, updatedAt: Date.now() }).run();
const degistir = (id: string, o: Partial<typeof vt.schema.products.$inferInsert>) => vt.db.update(vt.schema.products).set(o).where(eq(vt.schema.products.id, id)).run();
type Hareket = { productId: string; qty: number; type: 'mal_kabul' | 'cikis' | 'transfer' | 'sayim'; locationId?: number | null };
/** Panel belgesi: hareketleri ve uygulandı kaydı */
function belge(no: number, kind: 'mal_kabul' | 'cikis' | 'transfer' | 'sayim', satirlar: Omit<Hareket, 'type'>[]) {
  const now = Date.now();
  vt.tx((t) => {
    for (const s of satirlar) stok.belgeHareketiYaz(t, { ...s, type: kind, ref: String(no), effectiveAt: now }, now);
    t.insert(vt.schema.stockDocsApplied).values({ panelDocId: no, kind, isaret: 1, appliedAt: now + no }).run();
  });
}
const no = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let sira = 0;
type Kim = 'patron' | 'mudur' | 'kasa';
const ekran = (kim: Kim = 'mudur') => h.ok<EtiketEkraniDTO>(kim, 'GET', '/etiket');
const sayilar = async (...productIds: string[]) => (await h.ok<{ sayilar: Record<string, EtiketSayisi> }>('mudur', 'POST', '/etiket/sayilar', { productIds })).sayilar;
const istek = async (kim: Kim, satirlar: { productId: string; kopya: number; stoktan?: true; indirim?: true; sayildi?: true }[]) => {
  const { etiketler } = await h.ok<EtiketOnizlemeDTO>(kim, 'POST', '/etiket/onizleme', { productIds: satirlar.map((s) => s.productId) });
  return {
    id: no(++sira),
    ruloSurumu: (await ekran(kim)).ayar.surum,
    satirlar: satirlar.map(({ indirim, ...s }, n) => ({ ...s, fiyat: etiketler[n]!.urun!.fiyat, eski: indirim ? etiketler[n]!.urun!.eski : null })),
  };
};
const olsun = (o: Partial<EtiketIsiDTO>, kim: Kim = 'mudur') =>
  vi.waitFor(async () => {
    const is = (await ekran(kim)).is!;
    expect(is).toMatchObject(o);
    return is;
  }, { timeout: 4000, interval: 5 });
const bas = async (kim: Kim, ...satirlar: Parameters<typeof istek>[1]) => {
  const g = await istek(kim, satirlar);
  const is = await h.ok<EtiketIsiDTO>(kim, 'POST', '/etiket/is', g);
  await olsun({ id: g.id, asama: 'bitti' });
  return is;
};
const raf = async (kim: Kim, ad: 'degisen' | 'rafta' | 'biten') => (await h.ok<RafListesiDTO>(kim, 'GET', `/etiket/raf/urunler?liste=${ad}`)).satirlar;

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
async function kur(o: SanalYaziciAyari = {}) {
  vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
  sanal = new kopru.SanalYazici(o);
  yazici.etiketKoprusunuKur(sanal);
  yazici.etiketKoprusuAyarla();
  await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ dil: o.dil ?? 'tspl', dpi: 203 }));
}
/** Etiketi 40 ms'de basan Zebra: iş, sıradaki istekler gelirken sürer */
const yavas = async () => {
  await kur({ dil: 'zpl', dpm: 8, hiz: 40 });
  await new Promise((r) => setTimeout(r, 20));
};

beforeAll(async () => {
  h = await startApp();
  vt = await import('../server/db/client');
  stok = await import('../server/services/stok');
  kopru = await import('../server/lib/etiket-kopru');
  yazici = await import('../server/services/etiket-yazici');
  isModulu = await import('../server/services/etiket-is');
  Object.assign(isModulu.SURELER, { bekleme: 20, yayin: 0, kimlik: 10, tutulan: 10, hiz: 5, cikti: 15, ilk: 40, izleme: 120, duran: 250 });
}, 60_000);
afterEach(async () => {
  if (!sanal) return;
  sanal.stop();
  sanal = null;
  await vi.waitFor(async () => expect((await ekran('patron')).is?.asama ?? 'bitti').not.toMatch(/suruyor|bekliyor/));
});
afterAll(() => {
  yazici.etiketKoprusunuKur(null);
  h.cleanup();
});

describe('kapı', () => {
  it('kafede uçlar 403 profil_kapali', async () => {
    for (const kim of ['patron', 'kasa'] as const) {
      expect(await h.call(kim, 'POST', '/etiket/sayilar', { productIds: ['x'] })).toMatchObject({ status: 403, json: { code: 'profil_kapali' } });
      expect(await h.call(kim, 'GET', '/etiket/belge/1')).toMatchObject({ status: 403, json: { code: 'profil_kapali' } });
    }
  });

  it('stok kapalı mağazada seçim yok, uçlar nedeniyle 403; etiket yine basılır', async () => {
    await profiliKur(magaza());
    urun('a');
    expect(await ekran()).not.toHaveProperty('stokAdedi');
    for (const [m, yol] of [['POST', '/etiket/sayilar'], ['GET', '/etiket/belge/1']] as const)
      expect(await h.call('patron', m, yol, m === 'POST' ? { productIds: ['a'] } : undefined)).toMatchObject({ status: 403, json: { code: 'profil_kapali' } });
    await kur();
    expect(await bas('kasa', { productId: 'a', kopya: 2 })).toMatchObject({ toplam: 2 });
  });

  it('stok açıkken seçim yalnız stok yetkisi olana; öbürüne iki uç da 403 ve yanıtta adet yok', async () => {
    await profiliKur(magaza('stok'));
    belge(900, 'mal_kabul', [{ productId: 'a', qty: 61 }]);
    expect((await ekran('mudur')).stokAdedi).toBe(true);
    expect(await ekran('kasa')).not.toHaveProperty('stokAdedi');
    for (const [m, yol] of [['POST', '/etiket/sayilar'], ['GET', '/etiket/belge/900']] as const) {
      const r = await h.call('kasa', m, yol, m === 'POST' ? { productIds: ['a'] } : undefined);
      expect(r).toMatchObject({ status: 403, json: { code: 'forbidden' } });
      expect(JSON.stringify(r.json)).not.toContain('61');
    }
  });
});

describe('satış alanındaki adet', () => {
  it('stok ekranının Mağaza adedi: depodakiler sayılmaz; kaydı yok, sıfır, eksi, metre ve çok olan nedeniyle', async () => {
    vt.tx((t) => stok.depolariYaz(t, [{ id: ARKA, ad: 'Arka depo', kod: null, aktif: true }, { id: UST, ad: 'Üst kat', kod: null, aktif: true }], Date.now()));
    for (const id of ['depolu', 'deposuz', 'yalnizdepo', 'sifir', 'eksi', 'kayitsiz', 'cok']) urun(id);
    urun('kumas', { saleUnit: 'metre' });
    belge(901, 'mal_kabul', [{ productId: 'depolu', qty: 40, locationId: ARKA }, { productId: 'depolu', qty: 9, locationId: UST }, { productId: 'deposuz', qty: 14 }, { productId: 'yalnizdepo', qty: 30, locationId: ARKA }, { productId: 'sifir', qty: 4 }, { productId: 'kumas', qty: 48 }, { productId: 'cok', qty: 240 }]);
    belge(902, 'transfer', [{ productId: 'depolu', qty: -12, locationId: ARKA }, { productId: 'depolu', qty: 12 }]);
    belge(903, 'cikis', [{ productId: 'sifir', qty: -4 }, { productId: 'eksi', qty: -3 }]);
    const idler = ['depolu', 'deposuz', 'yalnizdepo', 'sifir', 'eksi', 'kayitsiz', 'cok', 'kumas'];
    expect(await sayilar(...idler, 'olmayan')).toEqual({
      depolu: { adet: 12, kopya: 12, not: null },
      deposuz: { adet: 14, kopya: 14, not: null },
      yalnizdepo: { adet: 0, kopya: 1, not: 'sifir' },
      sifir: { adet: 0, kopya: 1, not: 'sifir' },
      eksi: { adet: -3, kopya: 1, not: 'eksi' },
      kayitsiz: { adet: null, kopya: 1, not: 'bilinmiyor' },
      cok: { adet: 240, kopya: 100, not: 'cok' },
      kumas: { adet: 48, kopya: 1, not: 'olculu' },
      olmayan: { adet: null, kopya: 1, not: 'bilinmiyor' },
    });
    // Yönetim › Stok › Yer: Mağaza ile aynı
    const magazada = (await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?depo=magaza&q=Urun')).satirlar;
    const bizim = await sayilar(...idler);
    for (const s of magazada.filter((x) => x.tracked && idler.includes(x.productId))) expect([s.productId, bizim[s.productId]!.adet]).toEqual([s.productId, s.qty]);
  });

  it('sınırlar sunucuda: üründen 100’den çok 422, işte 2.000’den çok 400; hata metninde istenen sayı yok, 2.000 geçer', async () => {
    await kur();
    const idler = Array.from({ length: 21 }, (_, n) => `sinir${n}`);
    for (const id of idler) urun(id);
    const cok = await istek('mudur', idler.map((productId) => ({ productId, kopya: 97, stoktan: true })));
    const r = await h.call('mudur', 'POST', '/etiket/is', cok);
    expect(r).toMatchObject({ status: 400, json: { code: 'etiket_cok' } });
    expect(JSON.stringify(r.json)).not.toMatch(/2[.,]?037/);
    expect(await h.call('mudur', 'POST', '/etiket/is', { ...cok, satirlar: [{ ...cok.satirlar[0], kopya: 101 }] })).toMatchObject({ status: 422 });
    expect(IS_ETIKET_EN_COK).toBe(2000);
    const tam = await istek('mudur', idler.slice(0, 20).map((productId) => ({ productId, kopya: 100, stoktan: true })));
    expect(await h.ok<EtiketIsiDTO>('mudur', 'POST', '/etiket/is', tam)).toMatchObject({ toplam: 2000 });
    await h.ok('mudur', 'POST', `/etiket/is/${tam.id}/iptal`, {});
    await olsun({ asama: 'iptal' });
  });

  it('listeyle baskı arasındaki satış işi bozmaz: seçilen sayı kadar basılır', async () => {
    await kur();
    const { deposuz } = await sayilar('deposuz');
    belge(904, 'cikis', [{ productId: 'deposuz', qty: -5 }]);
    expect(await bas('mudur', { productId: 'deposuz', kopya: deposuz!.kopya, stoktan: true })).toMatchObject({ toplam: 14 });
    expect((await sayilar('deposuz')).deposuz).toMatchObject({ adet: 9 });
  });
});

describe('kör sayım: sayısı stoktan gelen iş', () => {
  const SAYI = 23;

  it('stok yetkisi olmayan ne sürerken ne bitince sayıyı görür; toplam, satırlar ve hata metni de söylemez', async () => {
    urun('gizli');
    belge(905, 'mal_kabul', [{ productId: 'gizli', qty: SAYI }]);
    await yavas();
    const g = await istek('mudur', [{ productId: 'gizli', kopya: SAYI, stoktan: true }]);
    const benim = await h.ok<EtiketIsiDTO>('mudur', 'POST', '/etiket/is', g);
    expect(benim).toMatchObject({ toplam: SAYI, stoktan: true, satirlar: [{ productId: 'gizli', kopya: SAYI, stoktan: true }] });
    const sayisiz = (x: unknown) => expect(JSON.stringify(x)).not.toMatch(new RegExp(`\\b${SAYI}\\b`));
    const kasadaki = (await ekran('kasa')).is!;
    expect(kasadaki).toMatchObject({ id: g.id, sayiGizli: true, toplam: 1, satirlar: [], kalan: [] });
    expect(kasadaki).not.toHaveProperty('stoktan');
    for (const x of [kasadaki, await h.ok('kasa', 'GET', `/etiket/is/${g.id}`)]) sayisiz(x);
    // Süren işin üstüne basmak isteyen kasiyere meşgul denir, kaçta kaç olduğu denmez
    const mesgul = await h.call<{ error: string }>('kasa', 'POST', '/etiket/is', await istek('kasa', [{ productId: 'a', kopya: 1 }]));
    expect(mesgul).toMatchObject({ status: 409, json: { code: 'etiket_yazici_mesgul' } });
    expect(mesgul.json.error).not.toMatch(/\d/);
    await olsun({ id: g.id, asama: 'bitti', gonderilen: SAYI });
    const biten = (await ekran('kasa')).is!;
    expect(biten).toMatchObject({ asama: 'bitti', sayiGizli: true });
    for (const x of [biten, await h.ok('kasa', 'GET', `/etiket/is/${g.id}`), await h.ok('kasa', 'POST', `/etiket/is/${g.id}/goruldu`, {}), await h.ok('kasa', 'POST', `/etiket/is/${g.id}/iptal`, {})]) sayisiz(x);
  });

  it('sonraki işten sonra da: eski işin özeti kimliğiyle sorulunca sayısız', async () => {
    await kur();
    const eski = (await ekran()).is!.id;
    await bas('kasa', { productId: 'a', kopya: 3 });
    expect((await ekran('kasa')).is).toMatchObject({ toplam: 3, gonderilen: 3 });
    expect((await ekran('kasa')).is).not.toHaveProperty('sayiGizli');
    expect(await h.ok('kasa', 'GET', `/etiket/is/${eski}`)).toMatchObject({ id: eski, sayiGizli: true, toplam: 1, gonderilen: 1 });
    expect(await h.ok('mudur', 'GET', `/etiket/is/${eski}`)).toMatchObject({ id: eski, toplam: SAYI, stoktan: true });
  });

  it('elle girilen işin meşgul hatası eskisi gibi kaçta kaç olduğunu söyler', async () => {
    await yavas();
    const g = await istek('mudur', [{ productId: 'a', kopya: 17 }]);
    await h.ok('mudur', 'POST', '/etiket/is', g);
    const r = await h.call<{ error: string }>('kasa', 'POST', '/etiket/is', await istek('kasa', [{ productId: 'a', kopya: 1 }]));
    expect(r.status).toBe(409);
    expect(r.json.error).toContain('17');
    expect((await ekran('kasa')).is).toMatchObject({ toplam: 17 });
    await olsun({ id: g.id, asama: 'bitti' });
  });

  it('kâğıt bitince, yarıda kalınca ve önceki işten taşınınca da hiçbir alanda sayı yok; ürünlerin adı kalır', async () => {
    const { gorulenIs } = await import('../server/services/etiket-stok');
    const kisi = (...izin: string[]) => ({ permissions: new Set(izin) }) as unknown as Parameters<typeof gorulenIs>[0];
    const satir = { productId: 'gizli', kopya: SAYI, eski: false, stoktan: true as const };
    const is: EtiketIsiDTO = {
      id: 'x', at: 0, asama: 'yarida', neden: 'kagit', gonderilen: SAYI, toplam: SAYI, iptalEdiliyor: false, sonEtiket: { ad: 'Urun a', kopya: SAYI, stoktan: true, once: [{ ad: 'Urun b', kopya: SAYI, stoktan: true }] },
      atlanan: [{ productId: 'c', ad: 'Urun c', neden: 'degisti', gonderilen: SAYI, belirsiz: SAYI }, { productId: 'd', ad: 'Urun d', neden: 'yok', gonderilen: 0, belirsiz: 0 }],
      satirlar: [satir], kalan: [{ ...satir, ad: 'Urun gizli' }], yazicida: SAYI, yinelenen: SAYI, silinen: [{ ...satir, ad: 'Urun e', degisti: true }], bilinmeyen: [{ ad: 'Urun f', kopya: SAYI, stoktan: true }], stoktan: true,
    };
    const gorunen = gorulenIs(kisi('etiket.bas', 'ayar.yonet'), is);
    expect(gorunen).toEqual({
      id: 'x', at: 0, asama: 'yarida', neden: 'kagit', gonderilen: 1, toplam: 1, iptalEdiliyor: false, sonEtiket: { ad: 'Urun a', kopya: 1, sayiGizli: true, once: [{ ad: 'Urun b', kopya: 1, sayiGizli: true }] },
      atlanan: [{ productId: 'c', ad: 'Urun c', neden: 'degisti', gonderilen: 1, belirsiz: 1 }, { productId: 'd', ad: 'Urun d', neden: 'yok', gonderilen: 0, belirsiz: 0 }],
      satirlar: [], kalan: [], yazicida: 1, yinelenen: 0, silinen: [{ productId: 'gizli', ad: 'Urun e', kopya: 1, eski: false, degisti: true, sayiGizli: true }], bilinmeyen: [{ ad: 'Urun f', kopya: 1, sayiGizli: true }], sayiGizli: true, gizliKalan: ['Urun gizli'],
    });
    expect(gorulenIs(kisi('etiket.bas', 'stok.yonet'), is)).toBe(is);
    // Elle girilen işin kendi sayıları yazar; önceki işten taşınan sayısı stoktan etiketinki yazmaz
    const { stoktan: _s, ...elle } = { ...is, satirlar: [{ productId: 'a', kopya: 4, eski: false }], kalan: [{ productId: 'a', kopya: 4, eski: false }, { ...satir, ad: 'Urun gizli' }], bilinmeyen: [{ ad: 'Urun f', kopya: 6 }, { ad: 'Urun g', kopya: SAYI, stoktan: true as const }] };
    expect(gorulenIs(kisi('etiket.bas'), { ...elle, yazicidaStoktan: true })).toEqual(gorulenIs(kisi('etiket.bas'), { ...elle, yazicida: 1 }));
    expect(gorulenIs(kisi('etiket.bas'), elle)).toEqual({
      ...elle, kalan: [{ productId: 'a', kopya: 4, eski: false }], gizliKalan: ['Urun gizli'],
      silinen: gorunen.silinen, bilinmeyen: [{ ad: 'Urun f', kopya: 6 }, { ad: 'Urun g', kopya: 1, sayiGizli: true }],
    });
  });

  it('yetkisizin gönderdiği `stoktan` sayılmaz: kendi işinin sayısını görür', async () => {
    await kur();
    expect(await bas('kasa', { productId: 'a', kopya: 4, stoktan: true })).toMatchObject({ toplam: 4 });
    expect((await ekran('kasa')).is).not.toHaveProperty('sayiGizli');
  });

  it('raf listesinde: o etiketin sayısı yetkisize yazılmaz; elle girilen sayı ikisine de yazar', async () => {
    await kur();
    urun('rafli', { listPrice: 150_000 });
    urun('elle', { listPrice: 150_000 });
    belge(906, 'mal_kabul', [{ productId: 'rafli', qty: SAYI }]);
    await bas('mudur', { productId: 'rafli', kopya: SAYI, stoktan: true, indirim: true }, { productId: 'elle', kopya: 3, indirim: true });
    const bul = async (kim: Kim, id: string) => (await raf(kim, 'rafta')).find((s) => s.productId === id)!;
    expect(await bul('mudur', 'rafli')).toMatchObject({ kopya: SAYI, stoktan: true });
    expect(await bul('kasa', 'rafli')).toMatchObject({ kopya: 0, sayiGizli: true });
    expect(JSON.stringify(await bul('kasa', 'rafli'))).not.toMatch(new RegExp(`\\b${SAYI}\\b`));
    for (const kim of ['mudur', 'kasa'] as const) {
      expect(await bul(kim, 'elle')).toMatchObject({ kopya: 3 });
      expect(await bul(kim, 'elle')).not.toHaveProperty('sayiGizli');
    }
    // Kaydın kendisi (label_prints) eskisi gibi: giden sayı
    expect(vt.db.select().from(vt.schema.labelPrints).where(eq(vt.schema.labelPrints.productId, 'rafli')).all().find((x) => x.tur === 'indirim')).toMatchObject({ copies: SAYI, price: 100_000, oldPrice: 150_000 });
    // Aynı etiketten kasiyer bir tane daha basınca kayıtta büyük sayı kalır, hâlâ gizli; fiyat değişip kasiyer basınca kendi sayısı
    await bas('kasa', { productId: 'rafli', kopya: 1, indirim: true, sayildi: true });
    expect(await bul('kasa', 'rafli')).toMatchObject({ kopya: 0, sayiGizli: true });
    degistir('rafli', { price: 90_000 });
    await bas('kasa', { productId: 'rafli', kopya: 2, indirim: true, sayildi: true });
    expect(await bul('kasa', 'rafli')).toMatchObject({ kopya: 2 });
    expect(await bul('kasa', 'rafli')).not.toHaveProperty('sayiGizli');
  });

  it('üç raf listesinde: sayısı gizli ürün kişi sayısını yazmadan basılmaz, ret adedi söylemez; yazınca satır kapanır', async () => {
    await kur();
    const listeler = {
      degisen: { urun: { price: 100_000 }, indirim: false, sonra: { price: 90_000 } },
      rafta: { urun: { price: 100_000, listPrice: 150_000 }, indirim: true, sonra: {} },
      biten: { urun: { price: 100_000, listPrice: 150_000 }, indirim: true, sonra: { price: 150_000, listPrice: null } },
    } as const;
    for (const [ad, o] of Object.entries(listeler) as ['degisen' | 'rafta' | 'biten', (typeof listeler)['rafta']][]) {
      const id = `say-${ad}`;
      urun(id, o.urun);
      await bas('mudur', { productId: id, kopya: SAYI, stoktan: true, ...(o.indirim ? { indirim: true as const } : {}) });
      if (Object.keys(o.sonra).length) degistir(id, o.sonra);
      const bul = async (kim: Kim) => (await raf(kim, ad)).find((s) => s.productId === id);
      expect(await bul('mudur'), ad).toMatchObject({ kopya: SAYI, stoktan: true });
      expect(await bul('kasa'), ad).toMatchObject({ kopya: 0, sayiGizli: true });
      // Okutulup listeye giren ürün de: basılacaklar listesi aynı işareti alır, stoğu gören almaz
      const bilgi = async (kim: Kim) => (await h.ok<EtiketOnizlemeDTO>(kim, 'POST', '/etiket/onizleme', { productIds: [id, 'a'] })).etiketler.map((e) => e.urun!.sayiGizli);
      expect([await bilgi('kasa'), await bilgi('mudur')], ad).toEqual([[true, undefined], [undefined, undefined]]);
      // Eski ekran 1 önerip tek dokunuşla basardı; ürün öbürlerinin arasındayken de
      const indirim = ad === 'rafta' ? { indirim: true as const } : {};
      for (const satirlar of [[{ productId: id, kopya: 1, ...indirim }], [{ productId: 'a', kopya: 2 }, { productId: id, kopya: SAYI, stoktan: true as const, ...indirim }]]) {
        const ret = await h.call<{ error: string }>('kasa', 'POST', '/etiket/is', await istek('kasa', satirlar));
        expect(ret, ad).toMatchObject({ status: 409, json: { code: 'etiket_sayilmali' } });
        expect(JSON.stringify(ret.json)).not.toMatch(/\d|say-/);
      }
      expect([!!(await bul('mudur')), !!(await bul('kasa'))], ad).toEqual([true, true]);
      expect(await bas('kasa', { productId: id, kopya: 5, sayildi: true, ...indirim }), ad).toMatchObject({ toplam: 5 });
      // Sayı tutsa da tutmasa da aynı yanıt; indirim etiketi doğru olan ürün rafta kalır, sayısı yine gizli
      if (ad === 'rafta') expect([(await bul('mudur'))!.kopya, (await bul('kasa'))!.sayiGizli]).toEqual([SAYI, true]);
      else expect([await bul('mudur'), await bul('kasa')], ad).toEqual([undefined, undefined]);
    }
  });

  it('kasiyerin yarıda kalan işinden artan etiketlerin sayısı stoktan geldiyse listede gizli kalır', async () => {
    await kur();
    urun('yarim');
    await bas('mudur', { productId: 'yarim', kopya: SAYI, stoktan: true });
    degistir('yarim', { price: 90_000 });
    const yaz = sanal!.yaz.bind(sanal);
    let giden = 0;
    sanal!.yaz = (yol, veri, bekliyor) => (giden++ ? Promise.reject(new kopru.EtiketKopruError('yazilamadi', 'çıkarıldı', false)) : yaz(yol, veri, bekliyor));
    const g = await istek('kasa', [{ productId: 'yarim', kopya: 12, sayildi: true }]);
    await h.ok('kasa', 'POST', '/etiket/is', g);
    await olsun({ id: g.id, asama: 'yarida' });
    await h.ok('kasa', 'POST', `/etiket/is/${g.id}/iptal`);
    sanal!.yaz = yaz;
    const bul = async (kim: Kim) => (await raf(kim, 'degisen')).find((s) => s.productId === 'yarim');
    expect(await bul('mudur')).toMatchObject({ stoktan: true });
    expect(await bul('kasa')).toMatchObject({ kopya: 0, sayiGizli: true });
    expect(await h.call('kasa', 'POST', '/etiket/is', await istek('kasa', [{ productId: 'yarim', kopya: 1 }]))).toMatchObject({ status: 409, json: { code: 'etiket_sayilmali' } });
  });

  it('eski sekme: stoğu gören kişi raftaki stoktan gelen sayıyı işaretsiz gönderirse de iş stoktan sayılır, başka sayı sayılmaz', async () => {
    await kur();
    urun('sekme');
    await bas('mudur', { productId: 'sekme', kopya: SAYI, stoktan: true });
    degistir('sekme', { price: 90_000 });
    expect(await bas('mudur', { productId: 'sekme', kopya: SAYI })).toMatchObject({ toplam: SAYI, stoktan: true });
    expect((await ekran('kasa')).is).toMatchObject({ sayiGizli: true, toplam: 1 });
    degistir('sekme', { price: 80_000 });
    expect((await raf('kasa', 'degisen')).find((s) => s.productId === 'sekme')).toMatchObject({ kopya: 0, sayiGizli: true });
    expect(await bas('mudur', { productId: 'sekme', kopya: 6 })).not.toHaveProperty('stoktan');
    // Yetkisizin yazdığı sayı raftakiyle aynı olsa da kendi sayısıdır, tuttuğu söylenmez
    urun('denk');
    await bas('mudur', { productId: 'denk', kopya: 31, stoktan: true });
    degistir('denk', { price: 90_000 });
    expect(await bas('kasa', { productId: 'denk', kopya: 31, sayildi: true })).toMatchObject({ toplam: 31 });
    expect((await ekran('kasa')).is).not.toHaveProperty('sayiGizli');
  });

  it('durdurulan stok işinde kasiyer kalan ürünlerin adını görür, sayısını görmez', async () => {
    urun('kalan1');
    urun('kalan2');
    await yavas();
    const g = await istek('mudur', [{ productId: 'kalan1', kopya: SAYI, stoktan: true }, { productId: 'kalan2', kopya: SAYI, stoktan: true }, { productId: 'a', kopya: 4 }]);
    await h.ok('mudur', 'POST', '/etiket/is', g);
    await h.ok('mudur', 'POST', `/etiket/is/${g.id}/iptal`, {});
    await olsun({ id: g.id, asama: 'iptal' });
    const is = (await ekran('kasa')).is!;
    // Elle yazılan sayı yazar, kasiyer onu listeye alabilir
    expect(is).toMatchObject({ sayiGizli: true, toplam: 1, kalan: [{ productId: 'a', kopya: 4 }] });
    expect(is.gizliKalan).toEqual(['Urun kalan1', 'Urun kalan2']);
    expect(is.kalan).toHaveLength(1);
    expect((await ekran('mudur')).is).not.toHaveProperty('gizliKalan');
    expect((await ekran('mudur')).is!.kalan.map((k) => k.productId)).toEqual(['kalan1', 'kalan2', 'a']);
  });

  describe('önceki işlerden taşınanlar', () => {
    const ID = no(9000);
    const satir = (productId: string, kopya: number) => ({ productId, ad: `Urun ${productId}`, kopya, fiyat: 100_000, eski: null });
    const silinen = (productId: string, kopya: number, o: { stoktan?: true; elle?: number } = {}) => ({ productId, ad: `Urun ${productId}`, kopya, eski: false, degisti: false, ...o });
    /** Kapanan işin kaydı: 10 etiketin 6'sı gitti, durduruldu */
    const yaz = async (o: Record<string, unknown>) => {
      const { setSyncState } = await import('../server/lib/settings');
      setSyncState(isModulu.ETIKET_IS_KEY, { id: ID, userId: 'x', at: 1, satirlar: [satir('a', 10)], toplam: 10, atlanan: [] });
      setSyncState(isModulu.ETIKET_ILERLEME_KEY, { id: ID, asama: 'iptal', neden: null, satir: 0, kopya: 6, gonderilen: 6, son: null, ucusta: false, atlanan: [], ...o });
    };

    it('aynı ürünün elle yazılan ve stoktan gelen kalanı: kasiyer yalnız elle yazılanı görür', async () => {
      const tasinan = [silinen('a', SAYI, { stoktan: true }), silinen('gizli', SAYI + 2, { stoktan: true, elle: 2 })];
      await yaz({ silinen: tasinan, tasinan: { silinen: tasinan, bilinmeyen: [] } });
      const [m, k] = [(await ekran('mudur')).is!, (await ekran('kasa')).is!];
      expect(m.kalan).toMatchObject([{ productId: 'a', kopya: SAYI + 4, stoktan: true }, { productId: 'gizli', kopya: SAYI + 2 }]);
      expect(k.kalan).toEqual([{ productId: 'a', kopya: 4, eski: false }, { productId: 'gizli', kopya: 2, eski: false }]);
      expect(k.gizliKalan).toEqual(['Urun a', 'Urun gizli']);
      expect(k.silinen).toEqual([{ productId: 'a', ad: 'Urun a', kopya: 1, eski: false, degisti: false, sayiGizli: true }, { productId: 'gizli', ad: 'Urun gizli', kopya: 2, eski: false, degisti: false }, { productId: 'gizli', ad: 'Urun gizli', kopya: 1, eski: false, degisti: false, sayiGizli: true }]);
      expect(JSON.stringify(k)).not.toMatch(new RegExp(`\\b(?:${SAYI}|${SAYI + 2}|${SAYI + 4})\\b`));
    });

    it('kasiyer listeye alınca ya da kartı kapatınca stoktan gelen yanı görüldü sayılmaz: sonraki işte stoğu görene yazar', async () => {
      const obek = (productId: string, adet: number, stoktan?: true) => ({ is: 'eski', satir: 0, kopya: 0, once: 0, adet, productId, ad: `Urun ${productId}`, fiyat: 100_000, eski: null, ...(stoktan ? { stoktan } : {}) });
      const { getSyncState } = await import('../server/lib/settings');
      const tasinan = () => getSyncState<{ tasinan?: { silinen: { productId: string; kopya: number }[]; bilinmeyen: { productId: string; adet: number }[] } }>(isModulu.ETIKET_ILERLEME_KEY)!.tasinan;
      const kur_ = () => yaz({ tasinan: { silinen: [silinen('gizli', SAYI + 2, { stoktan: true, elle: 2 }), silinen('b', 3)], bilinmeyen: [obek('gizli', 5, true), obek('gizli', 1), obek('b', 2)] } });
      await kur_();
      await h.ok('kasa', 'POST', `/etiket/is/${ID}/goruldu`, { productIds: ['gizli'] });
      expect(tasinan()).toMatchObject({ silinen: [{ productId: 'gizli', kopya: SAYI, stoktan: true }, { productId: 'b', kopya: 3 }], bilinmeyen: [{ productId: 'gizli', adet: 5 }, { productId: 'b', adet: 2 }] });
      expect(tasinan()!.silinen[0]).not.toHaveProperty('elle');
      await h.ok('kasa', 'POST', `/etiket/is/${ID}/goruldu`, {});
      expect(tasinan()).toMatchObject({ silinen: [{ productId: 'gizli', kopya: SAYI }], bilinmeyen: [{ productId: 'gizli', adet: 5 }] });
      expect(tasinan()!.silinen).toHaveLength(1);
      await h.ok('mudur', 'POST', `/etiket/is/${ID}/goruldu`, {});
      expect(tasinan()).toBeUndefined();
    });

    it('kayıp işareti: her kayıpta değişir, iki kişide de aynı, sayı taşımaz; kayıpsız işte yok', async () => {
      const isaret = async () => {
        const [m, k] = [(await ekran('mudur')).is!.kayipIsareti, (await ekran('kasa')).is!.kayipIsareti];
        expect(m).toBe(k);
        return m;
      };
      await yaz({});
      expect(await isaret()).toBeUndefined();
      await yaz({ silinen: [silinen('gizli', 5, { stoktan: true })] });
      const ilk = await isaret();
      expect(ilk).toEqual(expect.any(String));
      expect(await isaret()).toBe(ilk);
      await yaz({ silinen: [silinen('gizli', 10, { stoktan: true })] });
      const sonra = await isaret();
      expect(sonra).not.toBe(ilk);
      expect(sonra!.length).toBe(ilk!.length);
      // Yazıcı geri takılınca azalan kayıp yeni kayıp değildir
      await yaz({ silinen: [silinen('gizli', 5, { stoktan: true })] });
      expect(await isaret()).toBe(sonra);
      await yaz({});
    });
  });

  it('çıkmayan etiketin kaydı önceki haline dönünce gizliliği de döner', async () => {
    const m = await import('../server/services/etiket-raf');
    urun('donen');
    const yaz = (kopya: number, fiyat: number, stoktan?: true) => vt.tx((t) => m.rafaYaz(t, { productId: 'donen', fiyat, eski: null, kaynak: null, kopya, adet: kopya, kalan: 0, userId: 'x', stoktan }));
    yaz(SAYI, 100_000, true);
    const an = m.rafAni('donen');
    degistir('donen', { price: 80_000 });
    yaz(2, 80_000);
    expect(m.sayisiStoktan('donen', 'urun')).toBe(false);
    vt.tx((t) => m.rafaDondur(t, [{ productId: 'donen', raf: an }]));
    expect(m.sayisiStoktan('donen', 'urun')).toBe(true);
    expect(vt.db.select().from(vt.schema.labelPrints).where(eq(vt.schema.labelPrints.productId, 'donen')).get()).toMatchObject({ copies: SAYI, price: 100_000 });
  });

  it('yarıda kalan işin yenilemediği etiketlerin sayısı stoktansa gizlidir; kişinin kendi yazdığı sayıdan kalan yazar', async () => {
    await kur();
    const m = await import('../server/services/etiket-raf');
    const yaz = (id: string, kopya: number, kalan: number, stoktan?: true) => vt.tx((t) => m.rafaYaz(t, { productId: id, fiyat: 80_000, eski: null, kaynak: null, kopya, adet: kopya, kalan, userId: 'x', stoktan }));
    const bul = async (kim: Kim, id: string) => (await raf(kim, 'degisen')).find((s) => s.productId === id);
    for (const id of ['yarimstok', 'yarimelle']) {
      urun(id);
      vt.db.insert(vt.schema.labelPrints).values({ productId: id, tur: 'urun', price: 100_000, copies: 1, at: 1 }).run();
      degistir(id, { price: 80_000 });
    }
    yaz('yarimstok', 5, SAYI - 5, true);
    expect(await bul('mudur', 'yarimstok')).toMatchObject({ kopya: SAYI - 5, stoktan: true });
    expect(await bul('kasa', 'yarimstok')).toMatchObject({ kopya: 0, sayiGizli: true });
    const ret = await h.call<{ code: string }>('kasa', 'POST', '/etiket/is', await istek('kasa', [{ productId: 'yarimstok', kopya: 1 }]));
    expect(ret).toMatchObject({ status: 409, json: { code: 'etiket_sayilmali' } });
    yaz('yarimelle', 5, 3);
    for (const kim of ['mudur', 'kasa'] as const) expect(await bul(kim, 'yarimelle')).toMatchObject({ kopya: 3 });
    expect(await bul('kasa', 'yarimelle')).not.toHaveProperty('sayiGizli');
    // Stoktan sayılan işin yarıda bıraktığını kasiyer kendi sayısıyla sürdürdü, o da yarıda kaldı: kalan sayı yine stoktan bilinir
    yaz('yarimstok', 5, 9);
    expect(await bul('mudur', 'yarimstok')).toMatchObject({ kopya: SAYI - 10, stoktan: true });
    expect(await bul('kasa', 'yarimstok')).toMatchObject({ kopya: 0, sayiGizli: true });
    const on = await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: ['yarimstok'] });
    expect(on.etiketler[0]!.urun).toMatchObject({ sayiGizli: true });
  });

  it('stoktan basılmış etiketler rafta dururken kasiyerin yarıda kalan işi o sayıyı göstermez', async () => {
    await kur();
    const m = await import('../server/services/etiket-raf');
    const yaz = (id: string, g: { fiyat: number; eski?: number; kopya: number; kalan?: number; stoktan?: true }) =>
      vt.tx((t) => m.rafaYaz(t, { productId: id, eski: null, kaynak: g.eski ? 'panel' : null, adet: g.kopya, kalan: 0, userId: 'x', ...g }));
    const gorunen = async (kim: Kim, id: string) => (['degisen', 'biten', 'rafta'] as const).reduce(async (l, ad) => [...(await l), ...(await raf(kim, ad)).filter((s) => s.productId === id)], Promise.resolve<RafListesiDTO['satirlar']>([]));
    const denetle = async (id: string) => {
      const [k, y] = [await gorunen('kasa', id), await gorunen('mudur', id)];
      expect(k.length).toBeGreaterThan(0);
      // Kasiyer ya kendi yazdığı sayıyı görür ya hiçbirini
      for (const [n, s] of k.entries()) expect(s).toMatchObject(y[n]!.stoktan ? { kopya: 0, sayiGizli: true } : { kopya: y[n]!.kopya });
      expect(k.some((s) => s.sayiGizli)).toBe(true);
    };
    for (const id of ['gizli1', 'gizli2', 'gizli3']) {
      urun(id);
      yaz(id, { fiyat: 100_000, kopya: 17, stoktan: true });
      degistir(id, { price: 80_000, listPrice: 100_000 });
    }
    // 30 etiketlik işin 5'i gitti, fiyat değişti
    yaz('gizli1', { fiyat: 80_000, eski: 100_000, kopya: 5, kalan: 25 });
    degistir('gizli1', { price: 70_000 });
    await denetle('gizli1');
    // Stoktan basılan iş de yarıda kalmış, üstüne kasiyer 2 basmış
    yaz('gizli2', { fiyat: 80_000, eski: 100_000, kopya: 15, kalan: 2, stoktan: true });
    yaz('gizli2', { fiyat: 80_000, eski: 100_000, kopya: 2 });
    degistir('gizli2', { price: 70_000 });
    await denetle('gizli2');
    // Kasiyerin 3 etiketi yazıcıya giderken fiyat değişti
    degistir('gizli3', { price: 70_000 });
    yaz('gizli3', { fiyat: 80_000, eski: 100_000, kopya: 3 });
    await denetle('gizli3');
  });

  it('denetim kaydı: kayıtta sayı durur, stok yetkisi olmayan okuyan sayısız cümleyi görür', async () => {
    const kasaId = vt.db.select().from(vt.schema.users).all().find((u) => u.role === 'kasiyer')!.id;
    await h.ok('patron', 'PATCH', `/admin/users/${kasaId}`, { permGrant: ['ayar.yonet'] });
    await h.login('kasa', PINS.kasa!);
    const satirlar = async (kim: Kim) => (await h.ok<{ action: string; message: string; data: unknown }[]>(kim, 'GET', '/admin/audit?limit=200')).filter((a) => a.action === 'etiket.basim');
    const [m, k] = [await satirlar('mudur'), await satirlar('kasa')];
    expect(m.some((a) => a.message.includes(`${SAYI} / ${SAYI}`))).toBe(true);
    expect(k).toHaveLength(m.length);
    expect(JSON.stringify(k.map(({ message, data }) => ({ message, data })))).not.toMatch(new RegExp(`\\b${SAYI}\\b`));
    // Elle girilen sayı ikisinde de yazar
    expect(k.some((a) => a.message.includes('3 / 3'))).toBe(true);
    const { uyariCevirisi } = await import('@shared/sunucu-metni');
    const sayisiz = k.find((a) => a.message.startsWith('Etiket basımı bitti') && !/\d/.test(a.message))!;
    expect(sayisiz.message).toBe('Etiket basımı bitti; etiket sayısını yalnız stok yetkisi olan görür');
    expect(uyariCevirisi('en', sayisiz.message)).toBe('Label printing finished; only people with the stock permission see how many labels');
    await h.ok('patron', 'PATCH', `/admin/users/${kasaId}`, { permGrant: [] });
    await h.login('kasa', PINS.kasa!);
  });
});

describe('belgeden etiket', () => {
  it('mal kabul ve satış alanına transfer: her ürün bir kez, gelen adet bilgi olarak; sayım, çıkış ve depoya transfer değil', async () => {
    urun('silinmis', { extRemovedAt: Date.now(), extSource: 'panel', extId: '99' });
    urun('hizmet', { isService: true });
    belge(910, 'mal_kabul', [{ productId: 'deposuz', qty: 24 }, { productId: 'deposuz', qty: 6 }, { productId: 'cok', qty: 130, locationId: ARKA }, { productId: 'kumas', qty: 48 }, { productId: 'silinmis', qty: 2 }, { productId: 'hizmet', qty: 1 }]);
    belge(911, 'transfer', [{ productId: 'depolu', qty: -5, locationId: ARKA }, { productId: 'depolu', qty: 5 }]);
    belge(912, 'transfer', [{ productId: 'depolu', qty: -2 }, { productId: 'depolu', qty: 2, locationId: UST }]);
    belge(913, 'cikis', [{ productId: 'depolu', qty: -1 }]);
    belge(914, 'sayim', [{ productId: 'depolu', qty: 3 }]);
    const al = (n: number) => h.ok<EtiketBelgesiDTO>('mudur', 'GET', `/etiket/belge/${n}`);
    expect(await al(910)).toEqual({
      belge: 910,
      satirlar: [
        { productId: 'cok', gelen: { adet: 130, kopya: 100, not: 'cok' } },
        { productId: 'deposuz', gelen: { adet: 30, kopya: 30, not: null } },
        { productId: 'kumas', gelen: { adet: 48, kopya: 1, not: 'olculu' } },
      ],
    });
    expect((await al(911)).satirlar).toEqual([{ productId: 'depolu', gelen: { adet: 5, kopya: 5, not: null } }]);
    for (const n of [912, 913, 914]) expect((await al(n)).satirlar, String(n)).toEqual([]);
    expect(await h.call('mudur', 'GET', '/etiket/belge/4242')).toMatchObject({ status: 404 });
    // Yönetim › Stok'un kartı düğmeyi yalnız etiketi basılacak ürünü olan belgede çizer
    const { uygulananlar } = await h.ok<StokBelgeDurumuDTO>('mudur', 'GET', '/stock/belgeler');
    expect(uygulananlar.filter((u) => u.belge >= 910).map((u) => [u.belge, u.etiket ?? false])).toEqual([[914, false], [913, false], [912, false], [911, true], [910, true]]);
  });

  it('etiket basımı kapalı mağazada belge satırı eskisi gibi', async () => {
    await profiliKur({ ...magaza('stok'), ozellikler: ['barkod', 'mobilpara', 'iade', 'stok'] });
    const { uygulananlar } = await h.ok<StokBelgeDurumuDTO>('mudur', 'GET', '/stock/belgeler');
    expect(uygulananlar.some((u) => 'etiket' in u)).toBe(false);
  });
});
