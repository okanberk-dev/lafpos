import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StokBelgeDurumuDTO, StokGeriListesiDTO, StokGeriOnizlemeDTO, StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { PINS } from './harness';
import { DEPO, type Gecis, type StokluKasa, stokluKasa } from './stoklu-kasa';

/**
 * Panelde olup kasada eksik kalan stok belgelerini geri getirme (server/services/stok-geri-getir.ts, server/sync/stok-eksik.ts;
 * docs/03-ENTEGRASYON.md §4k). Kasa burada seviye 4'ü bilen bir derleme gibi koşar; bugünkü derleme
 * tests/stok-geri-getir-uyku.test.ts'te. Sınananlar: belgeler eski anları ve sırasıyla gelir, raftaki adet son sayımın
 * saydığıdır; iki kez ve parça parça geri getirme; bekleyen belge; sayım onarımı; önizleme; yarıda kalan her adımın kasayı
 * değiştirmemesi; panele giden mesaj; kendiliğinden karşılaştırma
 */
vi.mock('@shared/stok-belgesi', async (asil) => ({ ...(await asil<typeof import('@shared/stok-belgesi')>()), STOK_BELGE_SEVIYESI: 4 }));

const YOL = '/stock/geri-getir';
type Hatali = { code: string; error: string; anahtar?: string };
let k: StokluKasa;
let sifirla: () => void;
beforeAll(async () => {
  k = await stokluKasa();
  sifirla = k.kaydet();
}, 60_000);
afterAll(() => k?.cleanup());
beforeEach(async () => {
  sifirla();
  await k.soru();
  k.panel.istekler = [];
});

// ─── Kurulum ────────────────────────────────────────────────────────────────
const iso = (ms: number) => new Date(ms).toISOString();
/** Fişi uygular ve panelin arşivine koyar */
async function fis(id: number, tur: 'mal_kabul' | 'cikis' | 'transfer', satirlar: [number, number][], o: { hedefDepo?: number; an?: number } = {}) {
  await k.fis(id, tur, satirlar, o);
  k.panel.arsiv.push({ ...(k.panel.belgeler[0] as Record<string, unknown>), durum: 'uygulandi', egitim: k.ayar.trainingMode(), uygulandi: iso(k.uygulanan(id)!.appliedAt), uygulanmayan: [] });
}
/** Sayar, uygular ve panelin arşivine koyar */
async function say(...a: Parameters<StokluKasa['say']>) {
  k.panel.arsiv.push(await k.say(...a));
}
/** Satış alanındaki adet (bakiye bütün yerlerin toplamı) */
const magazada = (no: number) => k.bakiye(no) - k.depoda(no);
const denetim = (action: string, data: Record<string, unknown>) =>
  k.db.insert(k.schema.auditLog).values({ at: k.ilerle(), action, severity: 'uyari', message: 'Örnek', data } as typeof k.schema.auditLog.$inferInsert).run();
const STOK_TABLOLARI = ['stock_moves', 'stock_balances', 'stock_location_balances', 'stock_docs_applied'];
/** Bakiyeler hareketlerin toplamı */
function bakiyeleriKur() {
  k.tx((t) => {
    t.run(sql`delete from stock_balances`);
    t.run(sql`delete from stock_location_balances`);
    t.run(sql`insert into stock_balances (product_id, qty, updated_at) select product_id, sum(qty), ${k.simdi()} from stock_moves group by product_id`);
    t.run(sql`insert into stock_location_balances (product_id, location_id, qty, updated_at) select product_id, location_id, sum(qty), ${k.simdi()} from stock_moves where location_id is not null group by product_id, location_id`);
  });
}
/** Stoğu da boşaltan eski bitirmenin bıraktığı kasa: satış, belge ve hareket yok, gerçek kullanım başlamış */
async function eskiBitirme() {
  if (k.db.select().from(k.schema.businessDays).all().some((d) => d.closedAt == null)) await k.gunKapat();
  k.tx((t) => {
    const idler = t.select({ id: k.schema.stockDocsApplied.panelDocId }).from(k.schema.stockDocsApplied).all().map((r) => r.id);
    for (const ad of STOK_TABLOLARI) t.run(sql`delete from ${sql.identifier(ad)}`);
    k.ayar.setSyncState('stok.denemede', idler);
  });
  denetim('deneme.bitir', { backup: 'deneme-oncesi.db' });
  k.ayar.updateSettings({ demoMode: false, okcProvider: 'kapali', liveSince: k.simdi() });
  k.panel.belgeler = [];
  await k.soru();
  await k.gonder();
  k.ilerle();
  k.panel.istekler = [];
}
/** Veritabanı `don`'un yedeğine döner; panel kendi kayıtlarını bilir */
function veritabaniniDondur(don: () => void) {
  const { arsiv, isaret } = k.panel;
  const an = k.simdi();
  don();
  Object.assign(k.panel, { arsiv, isaret });
  k.ilerle(Math.max(0, an - k.simdi()) + 60_000);
}

// ─── İstekler ───────────────────────────────────────────────────────────────
const listele = (kim = 'patron') => k.h.call<StokGeriListesiDTO & Hatali>(kim, 'GET', YOL);
/** Pencere önce listeyi okur, önizleme o arşivi kullanır */
const onizle = async (belgeler: number[]) => {
  await listele();
  return k.h.call<StokGeriOnizlemeDTO & Hatali>('patron', 'POST', `${YOL}/onizle`, { belgeler });
};
const getir = (g: Record<string, unknown>, kim = 'patron') => k.h.call<StokGeriSonucuDTO & Hatali>(kim, 'POST', YOL, { pin: PINS[kim as 'patron'], gordum: true, ...g });
/** Önizler, geri getirir; önizlemenin söylediği ile olan aynı */
async function geriGetir(belgeler: number[]) {
  const o = await onizle(belgeler);
  expect(o.status, JSON.stringify(o.json)).toBe(200);
  const r = await getir({ belgeler, parmak: o.json.parmak });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  expect([...r.json.belgeler].sort((a, b) => a - b)).toEqual([...belgeler].sort((a, b) => a - b));
  expect([r.json.degisen, r.json.onarim]).toEqual([o.json.degisen, o.json.onarim]);
  for (const s of o.json.liste) {
    const no = Object.entries(k.u).find(([, id]) => id === s.productId)![0];
    expect(s.depo ? k.depoda(Number(no)) : magazada(Number(no)), s.name).toBe(s.sonra);
  }
  return { onizleme: o.json, sonuc: r.json };
}
const eksik = async () => (await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL)).belgeler;
const kart = () => k.h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler');
async function ret(istek: () => Promise<{ status: number; json: Hatali }>, status: number, code: string) {
  const once = [k.goruntu(), k.yedekler()];
  const r = await istek();
  expect([r.status, r.json.code]).toEqual([status, code]);
  expect([k.goruntu(), k.yedekler()]).toEqual(once);
}
const kutudakiGecisler = () => k.db.select().from(k.schema.outbox).orderBy(k.schema.outbox.id).all().filter((r) => r.target === ('lafmaliyet-stok-gecis' as typeof r.target)).map((r) => (r.payload as unknown as { govde: Gecis }).govde);
const hareketler = () => k.db.select().from(k.schema.stockMoves).all();
/** Defterin kimliksiz hâli: belgeler ve hareketler, uygulanma sırasıyla */
const defter = () => ({
  belgeler: k.db.select().from(k.schema.stockDocsApplied).all().map((b) => [b.panelDocId, b.kind, b.isaret, b.appliedAt, b.sira]).sort((a, b) => Number(a[0]) - Number(b[0])),
  hareketler: hareketler().map((m) => [m.ref, m.productId, m.type, m.qty, m.locationId, m.effectiveAt, m.at]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  bakiyeler: [1, 3, 4, 5, 6, 8].map((x) => [k.bakiye(x), k.depoda(x)]),
});

/** Kabul, transfer, çıkış ve tam sayım; satış yok */
async function gecmis() {
  await fis(1, 'mal_kabul', [[3, 100], [4, 10], [5, 6]]);
  await fis(2, 'transfer', [[3, 30]], { hedefDepo: DEPO });
  await fis(3, 'cikis', [[4, 2]]);
  await say(11, [[3, 68], [4, 8]], { sifirla: true });
  await fis(4, 'mal_kabul', [[4, 5]]);
}

describe('deneme biterken boşalmış stok', () => {
  it('bütün belgeler eski anları ve sırasıyla geri gelir; defter boşalmadan önceki gibidir', async () => {
    await gecmis();
    const once = defter();
    await eskiBitirme();
    expect(k.bakiye(3)).toBe(0);

    const l = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
    expect(l).toMatchObject({ acik: true, onarim: 0, onarilamayan: 0 });
    expect(l.belgeler.map((b) => [b.belge, b.tur, b.durum, b.egitim, b.ayniTur])).toEqual([
      [1, 'mal_kabul', 'hazir', true, false],
      [2, 'transfer', 'hazir', true, false],
      [3, 'cikis', 'hazir', true, false],
      [11, 'sayim', 'hazir', true, false],
      [4, 'mal_kabul', 'hazir', true, false],
    ]);
    const { onizleme, sonuc } = await geriGetir(l.belgeler.map((b) => b.belge));
    const sonra = defter();
    // Boşalmış defterde bütün geçmiş hareketlerden önce durur
    expect(sonra.belgeler.map((b) => b.slice(0, 4))).toEqual(once.belgeler.map((b) => b.slice(0, 4)));
    expect(sonra.belgeler.every((b) => b[4] === 0)).toBe(true);
    expect([sonra.hareketler, sonra.bakiyeler]).toEqual([once.hareketler, once.bakiyeler]);
    expect([magazada(3), k.depoda(3), k.bakiye(4), k.bakiye(5)]).toEqual([68, 30, 13, 0]);
    expect(onizleme).toMatchObject({ degisen: 2, sifirlanan: [], listeGorulmeli: false, panelDisi: [] });
    expect(onizleme.liste.map((x) => [x.name, x.depo?.name ?? null, x.once, x.sonra])).toEqual([['Ürün 3', null, 0, 68], ['Ürün 3', 'Arka depo', 0, 30], ['Ürün 4', null, 0, 13]]);

    // Gerçek kullanımda geri gelen belge gerçek stoktur; yeniden önerilmez, yeniden uygulanmaz
    expect(k.db.select().from(k.schema.stockDocsApplied).all().every((b) => !b.egitim && b.reportedAt !== null)).toBe(true);
    expect(k.ayar.getSyncState('stok.denemede')).toEqual([]);
    expect(await eksik()).toEqual([]);
    expect(k.yedekler().filter((x) => x.includes('stok-geri-oncesi'))).toEqual([sonuc.backup]);
    const kayit = k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'stok.geri_getir')!;
    expect(kayit.severity).toBe('uyari');
    expect(kayit.message).toBe(`Owner eksik stok belgelerini Asil yönetim panelinden geri getirdi: 1 sayım, 2 mal kabul, 1 stok çıkışı, 1 depo transferi; 0 sayım onarıldı, 2 ürünün adedi değişti; yedek ${sonuc.backup}`.replace('Owner', kayit.message.split(' eksik')[0]!));
    expect(kayit.data).toMatchObject({ belgeler: [1, 2, 3, 11, 4], onarilan: [11] });
  });

  it('panele geri getirilen belgelerin mesajı ve stok özeti gider; değişmeyen sayım satırı yazılmaz', async () => {
    await gecmis();
    await eskiBitirme();
    await geriGetir([1, 2, 3, 11, 4]);
    const [g, ...baska] = kutudakiGecisler();
    expect(baska).toEqual([]);
    expect([g!.neden, g!.belgeler.map((b) => b[0]).sort((a, b) => a - b), g!.duzeltmeler]).toEqual(['geri_yukle', [1, 2, 3, 4, 11], []]);
    await k.soru();
    await k.gonder();
    expect(k.panel.hatalar).toEqual([]);
    expect(k.giden('gecis')).toHaveLength(1);
    expect(k.giden('ozet').at(-1)).toMatchObject({ egitim: false, bakiyeler: expect.arrayContaining([[3, 98], [4, 13]]) });
  });

  it('deneme satışının üstünden sayılan adet kalır; panelde yazan fark düzelir', async () => {
    await k.gunAc();
    await fis(1, 'mal_kabul', [[1, 60], [3, 100]]);
    await k.satis([[3, 5], [1, 4]]);
    await say(11, [[1, 30], [2, 20], [3, 100]]);
    await k.satis([[3, 7]]);
    await eskiBitirme();
    await geriGetir([1, 11]);
    expect([k.bakiye(3), k.bakiye(1), k.satirlari(11, 3), k.satirlari(11, 1)]).toEqual([100, 50, [0], [-10]]);
    expect([...kutudakiGecisler()[0]!.duzeltmeler].sort((a, b) => a[1] - b[1])).toEqual([[11, 1, 40, -10], [11, 3, 100, 0]]);
  });

  it('kasadaki daha sonraki sayım geçerlidir: bulmadığı ürünü sıfırlar ve önizleme adıyla söyler', async () => {
    await gecmis();
    await eskiBitirme();
    await say(21, [[3, 40]], { sifirla: true });
    expect([magazada(3), k.bakiye(4)]).toEqual([40, 0]);
    const { onizleme } = await geriGetir([1, 2, 3, 11, 4]);
    expect(onizleme.sifirlanan).toEqual([{ name: 'Ürün 4', depo: null, adet: 13, belge: 21 }]);
    expect([magazada(3), k.bakiye(4), k.depoda(3)]).toEqual([40, 0, 30]);
    expect([k.satirlari(21, 3), k.satirlari(21, 4)]).toEqual([[-28], [-13]]);
    expect([...kutudakiGecisler()[0]!.duzeltmeler].filter((d) => d[0] === 21).sort((a, b) => a[1] - b[1])).toEqual([[21, 3, 68, -28], [21, 4, 13, -13]]);
    expect(await eksik()).toEqual([]);
  });

  it('gerçek satışlar geri gelen stoktan düşülmüş kalır', async () => {
    await gecmis();
    await eskiBitirme();
    await k.gunAc();
    await k.satis([[3, 3]]);
    expect(k.bakiye(3)).toBe(-3);
    // Gün açıkken de geri gelir; önizlemeden sonra yapılan satış önizlemeyi bozmaz
    const o = (await onizle([1, 2, 3, 11, 4])).json;
    await k.satis([[3, 1]]);
    const r = await getir({ belgeler: [1, 2, 3, 11, 4], parmak: o.parmak });
    expect([r.status, magazada(3)]).toEqual([200, 64]);
    expect(hareketler().filter((m) => m.type === 'satis')).toHaveLength(2);
  });

  it.each([[[1, 11], [2, 3, 4]], [[4, 3], [11, 2, 1]], [[11], [1, 2, 3, 4]]])('iki seferde geri getirme (%j, sonra %j) tek seferdekiyle aynı', async (once, sonra) => {
    await gecmis();
    const tam = defter();
    await eskiBitirme();
    await geriGetir(once);
    k.ilerle();
    expect((await eksik()).map((b) => [b.belge, b.ayniTur]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([...sonra].sort((a, b) => a - b).map((id) => [id, false]));
    await geriGetir(sonra);
    expect(defter().bakiyeler).toEqual(tam.bakiyeler);
    // Aynı turda uygulanan belgelerin sırası da eskisi gibi
    const sira = (d: ReturnType<typeof defter>) => [...d.belgeler].sort((a, b) => Number(a[3]) - Number(b[3])).map((b) => b[0]);
    expect(sira(defter())).toEqual(sira(tam));
    expect(await eksik()).toEqual([]);
  });

  it('ikinci kez geri getirme reddedilir, hiçbir satır iki kez yazılmaz', async () => {
    await gecmis();
    await eskiBitirme();
    const o = (await onizle([1, 2])).json;
    await getir({ belgeler: [1, 2], parmak: o.parmak });
    await ret(() => getir({ belgeler: [1, 2], parmak: o.parmak }), 409, 'geri_degisti');
    await ret(() => onizle([1]), 409, 'geri_degisti');
    expect(k.satirlari(1, 3)).toEqual([100]);
  });

  it('mal yeniden yazılmışsa eski belge uyarıyla gelir; başka türden belge uyarmaz', async () => {
    await gecmis();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    expect((await eksik()).map((b) => [b.belge, b.ayniTur])).toEqual([[1, true], [2, false], [3, false], [11, false], [4, true]]);
  });

  it('kasada olmayan ürün ve depo belgenin bütününü bekletir; ürün gelince belge seçilebilir', async () => {
    await gecmis();
    await eskiBitirme();
    const P = k.schema.products;
    k.db.update(P).set({ extId: 'r999' }).where(eq(P.id, k.u[5]!)).run();
    const L = k.schema.stockLocations;
    const depolar = k.db.select().from(L).all();
    k.db.delete(L).run();
    expect((await eksik()).map((b) => [b.belge, b.durum, b.eksikUrun, b.eksikUrunler])).toEqual([
      [1, 'urun_yok', 1, ['#5']],
      [2, 'depo_yok', 0, []],
      [3, 'hazir', 0, []],
      [11, 'urun_yok', 1, ['#5']],
      [4, 'hazir', 0, []],
    ]);
    await ret(() => onizle([1]), 409, 'geri_degisti');
    await ret(() => getir({ belgeler: [1, 3], parmak: 'x' }), 409, 'geri_degisti');
    k.db.update(P).set({ extId: 'r5' }).where(eq(P.id, k.u[5]!)).run();
    k.db.insert(L).values(depolar).run();
    await geriGetir([1, 2, 3, 11, 4]);
    expect([magazada(3), k.bakiye(4), k.depoda(3)]).toEqual([68, 13, 30]);
  });

  it('okunamayan ve panelde uygulanmamış belge: ilki bekler, ikincisi listelenmez', async () => {
    await gecmis();
    await eskiBitirme();
    k.panel.arsiv[2] = { ...k.panel.arsiv[2]!, tur: 'baska' };
    k.panel.arsiv[4] = { ...k.panel.arsiv[4]!, durum: 'onaylandi' };
    expect((await eksik()).map((b) => [b.belge, b.tur, b.durum])).toEqual([[1, 'mal_kabul', 'hazir'], [2, 'transfer', 'hazir'], [3, null, 'okunamadi'], [11, 'sayim', 'hazir']]);
  });

  it('kasanın uygulamadığı satır geri gelirken de yazılmaz', async () => {
    await fis(1, 'mal_kabul', [[3, 10], [10, 4]]);
    k.panel.arsiv[0]!.uygulanmayan = [[10, 'hizmet']];
    await eskiBitirme();
    await geriGetir([1]);
    expect([k.satirlari(1, 3), k.satirlari(1, 10)]).toEqual([[10], []]);
  });
});

describe('rastgele geçmiş', () => {
  /** Tekrarlanabilir sayı üreteci */
  const uret = (tohum: number) => () => {
    tohum = (tohum * 1_103_515_245 + 12_345) % 2_147_483_648;
    return tohum / 2_147_483_648;
  };
  async function belgeEkle(r: () => number, id: number) {
    const n = (en: number) => Math.floor(r() * en);
    const urunler = [3, 4, 5].filter(() => r() < 0.7);
    const satirlar = (urunler.length ? urunler : [3]).map((x): [number, number] => [x, 1 + n(20)]);
    const tur = n(5);
    if (tur === 0) await fis(id, 'cikis', satirlar);
    else if (tur === 1) await fis(id, 'transfer', satirlar, { hedefDepo: DEPO });
    else if (tur === 2) await fis(id, 'mal_kabul', satirlar);
    else await say(id, satirlar, { sifirla: r() < 0.5, ...(r() < 0.3 ? { depo: DEPO } : {}) });
  }
  const karistir = (r: () => number, l: number[]) => l.map((x) => [r(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  /** Eksik belgeler iki seferde, rastgele bölünerek gelir; bakiyeler ve raftaki adetler eksilmeden öncekidir */
  async function geriGelir(r: () => number, tam: ReturnType<typeof defter>) {
    const ids = karistir(r, (await eksik()).map((b) => b.belge));
    const bol = 1 + Math.floor(r() * (ids.length - 1));
    await geriGetir(ids.slice(0, bol));
    k.ilerle();
    if (ids.length > bol) await geriGetir(ids.slice(bol));
    const son = defter();
    expect(son.bakiyeler).toEqual(tam.bakiyeler);
    expect(son.belgeler.map((b) => b.slice(0, 4))).toEqual(tam.belgeler.map((b) => b.slice(0, 4)));
    // Bir sayımın sıfırladığı adet sonradan ortaya çıkan 0 farklı satır olarak da durabilir: 0 hareketler dışında aynı
    const dolu = (d: ReturnType<typeof defter>) => d.hareketler.filter((m) => m[3] !== 0);
    expect(dolu(son)).toEqual(dolu(tam));
    expect(await eksik()).toEqual([]);
  }

  it.each([1, 2, 3, 4, 5, 6])('boşalmış stok, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 8; id++) await belgeEkle(r, id);
    const tam = defter();
    await eskiBitirme();
    await geriGelir(r, tam);
  });

  it.each([11, 12, 13, 14, 15, 16])('yedekten dönen veritabanı, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 3; id++) await belgeEkle(r, id);
    const don = k.kaydet();
    for (let id = 4; id <= 9; id++) await belgeEkle(r, id);
    const tam = defter();
    veritabaniniDondur(don);
    await geriGelir(r, tam);
  });
});

it('panelin saati ileriyken belgeler kasa saatindeki eski anlarıyla gelir', async () => {
  await gecmis();
  const once = defter();
  await eskiBitirme();
  const KAYMA = 7 * 60_000;
  const ileri = (x: unknown) => iso(Date.parse(x as string) + KAYMA);
  k.panel.arsiv = k.panel.arsiv.map((b) => ({
    ...b,
    uygulandi: ileri(b.uygulandi),
    onaylandi: ileri(b.onaylandi),
    ...(b.tur === 'sayim' ? { bitti: ileri(b.bitti), satirlar: (b.satirlar as unknown[][]).map((s) => [...s.slice(0, 4), Number(s[4]) + KAYMA, s[5]]) } : {}),
  }));
  const asil = globalThis.fetch;
  globalThis.fetch = (async (i: string, x?: RequestInit) => {
    const y = await asil(i, x);
    return String(i).includes('uygulananlar') ? Response.json({ ...((await y.json()) as object), simdi: iso(k.simdi() + KAYMA) }) : y;
  }) as typeof fetch;
  try {
    await geriGetir([1, 2, 3, 11, 4]);
  } finally {
    globalThis.fetch = asil;
  }
  const sonra = defter();
  expect([sonra.belgeler.map((b) => b.slice(0, 4)), sonra.hareketler, sonra.bakiyeler]).toEqual([once.belgeler.map((b) => b.slice(0, 4)), once.hareketler, once.bakiyeler]);
});

describe('veritabanı yedekten geri yüklenince', () => {
  it('gerçek belgeler kırmızı uyarıda; geri gelince uyarı kalkar', async () => {
    await gecmis();
    await eskiBitirme();
    await geriGetir([1, 2, 3, 11, 4]);
    for (const b of k.panel.arsiv) b.egitim = false;
    const don = k.kaydet();
    await fis(5, 'mal_kabul', [[3, 12]]);
    await say(22, [[3, 80]], { bolum: [3] });
    const once = defter();
    veritabaniniDondur(don);
    expect((await kart()).eksik).toBeUndefined();

    // Sunucu açılırken geri yüklemenin sonucu okunur
    const klasor = join(process.env.ASILPOS_DATA_DIR!, 'geri-yukle');
    mkdirSync(klasor, { recursive: true });
    writeFileSync(join(klasor, 'son.json'), JSON.stringify({ at: k.simdi(), pathname: 'ornek.db', copy: 'onceki.db' }));
    k.ilerle();
    (await import('../server/sync/yedek')).recordRestoreResult();
    await k.soru();
    expect((await kart()).eksik).toEqual([5, 22]);
    expect((await eksik()).map((b) => [b.belge, b.egitim, b.durum])).toEqual([[5, false, 'hazir'], [22, false, 'hazir']]);
    await geriGetir([5, 22]);
    expect((await kart()).eksik).toBeUndefined();
    expect([defter().bakiyeler, defter().belgeler.map((b) => b.slice(0, 4))]).toEqual([once.bakiyeler, once.belgeler.map((b) => b.slice(0, 4))]);
  });

  it('deneme sürüyorsa belge deneme stoğu olarak gelir; sonra silinen deneme günü sayımı bozmaz', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    const don = k.kaydet();
    await k.gunAc();
    await fis(2, 'mal_kabul', [[4, 10]]);
    veritabaniniDondur(don);
    await k.gunAc();
    await k.satis([[3, 5]]);
    await k.satis([[4, 1]]);
    await geriGetir([2]);
    expect(k.uygulanan(2)).toMatchObject({ egitim: true });
    expect(kutudakiGecisler()).toEqual([]);
    await say(11, [[3, 95], [4, 9]]);
    const gun = await k.gunKapat();
    k.ilerle();
    await k.h.ok('patron', 'POST', `/cash/days/${gun.id}/delete`, { confirmDate: gun.date });
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([95, 9]);
    expect([k.uygulanan(2), k.uygulanan(11)].every(Boolean)).toBe(true);
  });
});

describe('eski bir silmenin bozduğu sayım', () => {
  /** Sayımın altındaki satışlar sayım düzeltilmeden silinmiş: adet, silinen satış kadar fazladır */
  async function bozuk() {
    await k.gunAc();
    await fis(1, 'mal_kabul', [[3, 100], [4, 10]]);
    await k.satis([[3, 5]]);
    await say(11, [[3, 95], [4, 10]]);
    await k.satis([[3, 2]]);
    await say(12, [[3, 90]], { bolum: [3] });
    await k.gunKapat();
    k.ilerle();
    k.tx((t) => void t.run(sql`delete from stock_moves where type = 'satis'`));
    bakiyeleriKur();
    denetim('day.delete', {});
    k.panel.istekler = [];
  }

  it('paneldeki kayda göre düzelir, bozulmayan sayım ve ürün aynı kalır; ikinci kez onarılmaz', async () => {
    await bozuk();
    await say(13, [[4, 9]], { bolum: [4] });
    // Defterin söylediği: 100 + (95 − 95) + (90 − 93)
    expect(k.bakiye(3)).toBe(97);
    const l = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
    expect(l).toMatchObject({ belgeler: [], onarim: 2, onarilamayan: 0 });
    const { onizleme } = await geriGetir([]);
    expect(onizleme).toMatchObject({ onarim: 2, degisen: 1, listeGorulmeli: false, liste: [{ name: 'Ürün 3', once: 97, sonra: 90, neden: 'sayim' }] });
    expect([k.bakiye(3), k.satirlari(11, 3), k.satirlari(12, 3)]).toEqual([90, [-5], [-5]]);
    expect([k.bakiye(4), k.satirlari(11, 4), k.satirlari(13, 4)]).toEqual([9, [0], [-1]]);
    expect(kutudakiGecisler()).toMatchObject([{ neden: 'geri_yukle', belgeler: [], duzeltmeler: expect.arrayContaining([[11, 3, 100, -5], [12, 3, 95, -5]]) }]);
    expect(await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL)).toMatchObject({ belgeler: [], onarim: 0, onarilamayan: 0 });
    await ret(() => onizle([]), 422, 'geri_secim_yok');
  });

  it('panelde yazan fark deftere uymuyorsa adet olduğu gibi kalır, ürün listelenir ve görülmeden geri getirilmez', async () => {
    await bozuk();
    const kayit = k.panel.arsiv.find((b) => b.id === 11)!;
    kayit.satirlar = (kayit.satirlar as unknown[][]).map((s) => (s[0] === 3 ? [...s.slice(0, 5), 1] : s));
    const o = (await onizle([])).json;
    expect(o).toMatchObject({ listeGorulmeli: true, liste: [{ name: 'Ürün 3', belirsiz: true }] });
    await ret(() => getir({ belgeler: [], parmak: o.parmak, gordum: false }), 409, 'geri_liste_gorulmedi');
  });

  it('panelin arşivinde olmayan sayım onarılmaz, sayısı söylenir', async () => {
    await bozuk();
    k.panel.arsiv = k.panel.arsiv.filter((b) => b.id !== 11);
    expect(await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL)).toMatchObject({ onarim: 1, onarilamayan: 1 });
  });
});

describe('retler ve yarıda kalan geri getirme', () => {
  beforeEach(async () => {
    await gecmis();
    await eskiBitirme();
  });

  it('yalnız patron, kendi PIN’iyle', async () => {
    await ret(() => listele('mudur'), 403, 'geri_patron');
    expect((await listele('kasa')).status).toBe(403);
    await ret(() => getir({ belgeler: [1], parmak: 'x' }, 'mudur'), 403, 'geri_patron');
    const { parmak } = (await onizle([1])).json;
    await ret(() => getir({ belgeler: [1], parmak, pin: '000000' }), 403, 'pin_invalid');
  });

  it('önizleme hiçbir şey yazmaz; seçim, arşiv ya da ürün değişince eski önizleme geçmez', async () => {
    const once = [k.goruntu(), k.yedekler()];
    const o = (await onizle([1, 4])).json;
    expect([k.goruntu(), k.yedekler()]).toEqual(once);
    await ret(() => getir({ belgeler: [1], parmak: o.parmak }), 409, 'geri_degisti');
    k.panel.arsiv[0]!.satirlar = [[3, null, null, 99]];
    await ret(() => getir({ belgeler: [1, 4], parmak: o.parmak }), 409, 'geri_degisti');
    await ret(() => onizle([]), 422, 'geri_secim_yok');
    await ret(() => onizle([777]), 409, 'geri_degisti');
  });

  it('arşiv alınamazsa kasada hiçbir şey değişmez', async () => {
    const { parmak } = (await onizle([1])).json;
    k.panel.kapali = true;
    const asil = globalThis.fetch;
    globalThis.fetch = (async (i: string, x?: RequestInit) => (String(i).includes('uygulananlar') ? new Response(null, { status: 500 }) : asil(i, x))) as typeof fetch;
    try {
      const once = k.goruntu();
      const r = await getir({ belgeler: [1], parmak });
      expect([r.status, r.json.code]).toEqual([502, 'arsiv_okunamadi']);
      const { sync_state: _a, ...sonra } = k.goruntu();
      const { sync_state: _b, ...ilk } = once;
      expect(sonra).toEqual(ilk);
      expect((await listele()).json.code).toBe('arsiv_okunamadi');
    } finally {
      globalThis.fetch = asil;
    }
  });

  it('yedek alınamazsa ve yazdıktan sonraki denetim tutmazsa hiçbir satır değişmez', async () => {
    if (!('function' in k.c.sqlite)) return;
    const { parmak } = (await onizle([1, 11])).json;
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    const yedek = vi.spyOn(k.c.sqlite, 'backup').mockRejectedValueOnce(new Error('disk dolu'));
    await ret(() => getir({ belgeler: [1, 11], parmak }), 500, 'geri_yedek');
    yedek.mockRestore();
    // Yazılan bakiyeyi bozan bir tetikleyici: denetim yakalar
    k.c.sqlite.exec(`create trigger ornek_bozan after insert on stock_moves when new.ref = '1' begin update stock_moves set qty = qty + 1 where id = new.id; end`);
    try {
      const once = k.goruntu();
      const r = await getir({ belgeler: [1, 11], parmak });
      expect([r.status, r.json.code]).toEqual([500, 'geri_alinamadi']);
      expect(k.goruntu()).toEqual(once);
    } finally {
      k.c.sqlite.exec('drop trigger ornek_bozan');
      sessiz.mockRestore();
    }
    expect((await getir({ belgeler: [1, 11], parmak })).status).toBe(200);
  });
});

describe('kendiliğinden karşılaştırma', () => {
  const arsivIstekleri = () => k.panel.istekler.filter((i) => i.yol === 'stok/uygulananlar' && !i.q.has('belge'));
  const elle = async () => {
    k.ayar.setSyncState('stok.belgeler', { ...k.ayar.getSyncState<Record<string, unknown>>('stok.belgeler'), sonElle: 0 });
    return k.h.ok<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al');
  };

  it('yeni derlemede bir kez, düğmede her seferinde; eksik deneme belgesi uyarı vermez', async () => {
    await gecmis();
    await eskiBitirme();
    await k.soru();
    expect(arsivIstekleri()).toHaveLength(0);
    expect((await elle()).eksik).toBeUndefined();
    expect(arsivIstekleri()).toHaveLength(1);
    // Derleme değişti
    k.ayar.setSyncState('stok.eksik', { ...k.ayar.getSyncState<Record<string, unknown>>('stok.eksik'), build: -1 });
    await k.soru();
    await k.soru();
    expect(arsivIstekleri()).toHaveLength(2);
    for (const b of k.panel.arsiv) b.egitim = false;
    expect((await elle()).eksik).toEqual([1, 2, 3, 4, 11]);
  });

  it('panele ulaşılamazsa son bilinen uyarı kalır, beklemesi dolunca yeniden sorulur', async () => {
    await gecmis();
    await eskiBitirme();
    for (const b of k.panel.arsiv) b.egitim = false;
    expect((await elle()).eksik).toHaveLength(5);
    const asil = globalThis.fetch;
    let sayi = 0;
    globalThis.fetch = (async (i: string, x?: RequestInit) => (String(i).includes('uygulananlar') ? (sayi++, new Response(null, { status: 429, headers: { 'retry-after': '120' } })) : asil(i, x))) as typeof fetch;
    try {
      expect((await elle()).eksik).toHaveLength(5);
      // Panelin istediği süre dolmadan ne düğme ne liste yeniden sorar
      await elle();
      expect((await listele()).json.code).toBe('arsiv_okunamadi');
      expect(sayi).toBe(1);
    } finally {
      globalThis.fetch = asil;
    }
    k.ilerle(130_000);
    expect(await eksik()).toHaveLength(5);
  });

  it('panel devri bilmiyorsa liste kapalı döner, arşive istek gitmez', async () => {
    k.panel.v = 3;
    k.panel.isaret++;
    await k.soru();
    k.panel.istekler = [];
    expect(await k.h.ok('patron', 'GET', YOL)).toEqual({ acik: false, belgeler: [], onarim: 0, onarilamayan: 0 });
    await ret(() => onizle([1]), 409, 'geri_kapali');
    expect(k.panel.istekler).toEqual([]);
  });
});
