import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StokBelgeDurumuDTO, StokGeriListesiDTO, StokGeriOnizlemeDTO, StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { TEMIZ_SOZLERI } from '@shared/deneme-temiz';
import { businessDate } from '@shared/time';
import { ulid } from '../server/lib/ids';
import { PINS } from './harness';
import { DEPO, type Gecis, type StokluKasa, stokluKasa, YENI_PIN } from './stoklu-kasa';

/**
 * Panelde olup kasada eksik kalan stok belgelerini geri getirme (server/services/stok-geri-getir.ts, server/sync/stok-eksik.ts;
 * docs/03-ENTEGRASYON.md §4k). Kasa burada seviye 4'ü bilen bir derleme gibi koşar; bugünkü derleme
 * tests/stok-geri-getir-uyku.test.ts'te. Sınananlar: belgeler eski anları ve sırasıyla gelir, raftaki adet son sayımın
 * saydığıdır; iki kez ve parça parça geri getirme; belgenin bilinenleri; bekleyen belge; sayım onarımı; her geri getirmede
 * önizlemenin "sonra"sı bütün ürün ve yerlerde onaydan sonraki adettir; yarıda kalan her adımın kasayı değiştirmemesi; panele giden mesaj; kendiliğinden karşılaştırma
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
  rmSync(gunluk(), { force: true });
  rmSync(sonYukleme(), { force: true });
  // Saat test boyunca ilerler: açılan gün gece yarısını aşmasın diye akşama kalan test ertesi sabah başlar
  if (new Date(k.simdi()).getUTCHours() >= 15) {
    k.ilerle(12 * 3600_000);
    k.ertesiGun();
  }
  await k.soru();
  k.panel.istekler = [];
});

/** Belgeler uygulanırken kasada hangilerinin durduğu, veritabanının dışında */
const gunluk = () => join(process.env.ASILPOS_DATA_DIR!, 'geri-yukle', 'stok-belgeleri.json');
/** Son bulut yedeği yüklemesinin sonucu, o da veritabanının dışında */
const sonYukleme = () => join(process.env.ASILPOS_DATA_DIR!, 'geri-yukle', 'son.json');

// ─── Kurulum ────────────────────────────────────────────────────────────────
const iso = (ms: number) => new Date(ms).toISOString();
/** Fişi uygular ve panelin arşivine koyar */
async function fis(id: number, tur: 'mal_kabul' | 'cikis' | 'transfer', satirlar: [number, number][], o: { depo?: number; hedefDepo?: number; an?: number } = {}) {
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
/** Stoğu da boşaltan eski bitirmenin bıraktığı kasa: satış, belge ve hareket yok, gerçek kullanım başlamış. `ek`: temiz başlangıçta silinen stok */
async function eskiBitirme(ek: Record<string, unknown> = {}) {
  if (k.db.select().from(k.schema.businessDays).all().some((d) => d.closedAt == null)) await k.gunKapat();
  k.tx((t) => {
    const idler = t.select({ id: k.schema.stockDocsApplied.panelDocId }).from(k.schema.stockDocsApplied).all().map((r) => r.id);
    for (const ad of STOK_TABLOLARI) t.run(sql`delete from ${sql.identifier(ad)}`);
    k.ayar.setSyncState('stok.denemede', idler);
  });
  denetim('deneme.bitir', { backup: 'deneme-oncesi.db', ...ek });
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
const onizlemeIste = (belgeler: number[]) => k.h.call<StokGeriOnizlemeDTO & Hatali>('patron', 'POST', `${YOL}/onizle`, { belgeler });
/** Pencere önce listeyi okur, önizleme o arşivi kullanır */
const onizle = async (belgeler: number[]) => {
  await listele();
  return onizlemeIste(belgeler);
};
const getir = (g: Record<string, unknown>, kim = 'patron') => k.h.call<StokGeriSonucuDTO & Hatali>(kim, 'POST', YOL, { pin: PINS[kim as 'patron'], gordum: true, ...g });
/** Her ürünün her yerdeki adedi, önizlemenin satırlarıyla aynı anahtarla */
const adetler = () => Object.fromEntries(Object.entries(k.u).flatMap(([no, id]) => [[`${id}:`, magazada(Number(no))], [`${id}:${DEPO}`, k.depoda(Number(no))]]));
/** Önizler, geri getirir. Onaydan sonra her ürün her yerde önizlemede yazan adettedir, listede olmayan değişmemiştir */
async function geriGetir(belgeler: number[], arada?: () => Promise<unknown>) {
  let o = await onizle(belgeler);
  if (arada) {
    expect(o.status, JSON.stringify(o.json)).toBe(200);
    const satilan = o.json.liste.some((x) => x.productId === k.u[3] && !x.depo);
    await arada();
    // Listedeki ürün önizlemeden sonra satıldıysa "sonra"sı artık doğru değildir: yeni önizleme gerekir
    if (satilan) await ret(() => getir({ belgeler, parmak: o.json.parmak }), 409, 'geri_degisti');
    o = await onizle(belgeler);
  }
  expect(o.status, JSON.stringify(o.json)).toBe(200);
  const yeri = (x: StokGeriOnizlemeDTO['liste'][number]) => `${x.productId}:${x.depo?.id ?? ''}`;
  const once = adetler();
  for (const x of o.json.liste) {
    expect(once[yeri(x)], x.name).toBe(x.once);
    expect(x.once !== x.sonra || x.sifirlandi || x.belirsiz, x.name).toBe(true);
  }
  const r = await getir({ belgeler, parmak: o.json.parmak });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  expect(adetler()).toEqual({ ...once, ...Object.fromEntries(o.json.liste.map((x) => [yeri(x), x.sonra])) });
  expect([...r.json.belgeler].sort((a, b) => a - b)).toEqual([...belgeler].sort((a, b) => a - b));
  expect([r.json.degisen, r.json.onarim]).toEqual([o.json.degisen, o.json.onarim]);
  return { onizleme: o.json, sonuc: r.json };
}
/** Önizlemenin satırları: ürün, yer, şimdi, sonra, bir sayım sıfırladıysa `sıfır` */
const satirlar = (o: StokGeriOnizlemeDTO) => o.liste.map((x) => [x.name, x.depo?.name ?? null, x.once, x.sonra, ...(x.sifirlandi ? ['sıfır'] : [])]);
const eksik = async () => (await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL)).belgeler;
const numaralar = async () => (await eksik()).map((b) => b.belge);
const kart = () => k.h.ok<StokBelgeDurumuDTO>('patron', 'GET', '/stock/belgeler');
/** Kasanın bütün satırları ve yedekleri; belge listesinin son alındığı anı yazan kayıt dışında */
const kasaHali = () => {
  const g = k.goruntu();
  return [{ ...g, sync_state: g.sync_state!.filter((x) => x.key !== 'stok.belgeler') }, k.yedekler()];
};
async function ret(istek: () => Promise<{ status: number; json: Hatali }>, status: number, code: string) {
  const once = kasaHali();
  const r = await istek();
  expect([r.status, r.json.code]).toEqual([status, code]);
  expect(kasaHali()).toEqual(once);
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
    expect(l.belgeler.map((b) => [b.belge, b.tur, b.durum, b.egitim])).toEqual([
      [1, 'mal_kabul', 'hazir', true],
      [2, 'transfer', 'hazir', true],
      [3, 'cikis', 'hazir', true],
      [11, 'sayim', 'hazir', true],
      [4, 'mal_kabul', 'hazir', true],
    ]);
    const { onizleme, sonuc } = await geriGetir(l.belgeler.map((b) => b.belge));
    const sonra = defter();
    // Boşalmış defterde bütün geçmiş hareketlerden önce durur
    expect(sonra.belgeler.map((b) => b.slice(0, 4))).toEqual(once.belgeler.map((b) => b.slice(0, 4)));
    expect(sonra.belgeler.every((b) => b[4] === 0)).toBe(true);
    expect([sonra.hareketler, sonra.bakiyeler]).toEqual([once.hareketler, once.bakiyeler]);
    expect([magazada(3), k.depoda(3), k.bakiye(4), k.bakiye(5)]).toEqual([68, 30, 13, 0]);
    // Sayımın sıfırladığı ürün, adedi 0'dan 0'a gelse de listede yazar
    expect(onizleme).toMatchObject({ degisen: 2, panelDisi: [] });
    expect(satirlar(onizleme)).toEqual([['Ürün 3', null, 0, 68], ['Ürün 3', 'Arka depo', 0, 30], ['Ürün 4', null, 0, 13], ['Ürün 5', null, 0, 0, 'sıfır']]);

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
    expect(satirlar(onizleme)).toEqual([['Ürün 3', 'Arka depo', 0, 30], ['Ürün 4', null, 0, 0, 'sıfır'], ['Ürün 5', null, 0, 0, 'sıfır']]);
    expect([magazada(3), k.bakiye(4), k.depoda(3)]).toEqual([40, 0, 30]);
    expect([k.satirlari(21, 3), k.satirlari(21, 4)]).toEqual([[-28], [-13]]);
    expect([...kutudakiGecisler()[0]!.duzeltmeler].filter((d) => d[0] === 21).sort((a, b) => a[1] - b[1])).toEqual([[21, 3, 68, -28], [21, 4, 13, -13]]);
    expect(await eksik()).toEqual([]);
  });

  it('önizleme her ürünün adedini yazar: geri gelen belge, sayımın sıfırladığı ürün ve sayımdan sonra gelen mal', async () => {
    const gelen = async (belgeler: number[]) => satirlar((await geriGetir(belgeler)).onizleme);
    await fis(1, 'mal_kabul', [[3, 100]]);
    await eskiBitirme();
    expect(await gelen([1])).toEqual([['Ürün 3', null, 0, 100]]);
    await say(21, [[3, 40]]);
    await fis(2, 'mal_kabul', [[4, 6], [5, 8]]);
    const don = k.kaydet();
    // Sayım 4'ü ve 5'i bulmadı; 5 sonra yeniden geldi, 3'e de mal eklendi
    await say(22, [[3, 40]], { sifirla: true });
    await fis(3, 'mal_kabul', [[3, 7], [5, 9]]);
    veritabaniniDondur(don);
    expect(await gelen([22, 3])).toEqual([['Ürün 3', null, 40, 47], ['Ürün 4', null, 6, 0, 'sıfır'], ['Ürün 5', null, 8, 9, 'sıfır']]);
  });

  it('kasadaki sayımın hem öncesine hem sonrasına mal gelirse adet sayılan ile sonrakinin toplamıdır', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await eskiBitirme();
    await say(21, [[3, 40]]);
    const don = k.kaydet();
    await fis(5, 'mal_kabul', [[3, 7]]);
    veritabaniniDondur(don);
    const { onizleme } = await geriGetir([1, 5]);
    expect(satirlar(onizleme)).toEqual([['Ürün 3', null, 40, 47]]);
    expect(k.satirlari(21, 3)).toEqual([-60]);
  });

  it('gerçek satışlar geri gelen stoktan düşülmüş kalır', async () => {
    await gecmis();
    await eskiBitirme();
    await k.gunAc();
    await k.satis([[3, 3]]);
    expect(k.bakiye(3)).toBe(-3);
    // Gün açıkken de geri gelir. Önizlemeden sonraki satış önizlemeyi geçersiz kılar: "sonra" onaydan sonraki adettir
    await geriGetir([1, 2, 3, 11, 4], () => k.satis([[3, 1]]));
    expect(magazada(3)).toBe(64);
    expect(hareketler().filter((m) => m.type === 'satis')).toHaveLength(2);
  });

  it.each([[[1, 11], [2, 3, 4]], [[4, 3], [11, 2, 1]], [[11], [1, 2, 3, 4]]])('iki seferde geri getirme (%j, sonra %j) tek seferdekiyle aynı', async (once, sonra) => {
    await gecmis();
    const tam = defter();
    await eskiBitirme();
    await geriGetir(once);
    k.ilerle();
    expect((await numaralar()).sort((a, b) => a - b)).toEqual([...sonra].sort((a, b) => a - b));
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

  it('belgenin bilinenleri: yeri, ürünleri, aynı ürünleri yazan öbür belgeler; öğüt ve seçim yok', async () => {
    await gecmis();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    const l = await eksik();
    expect(l.map((b) => [b.belge, b.yerler, b.satirlar.map((x) => [x.name, x.adet])])).toEqual([
      [1, [null], [['Ürün 3', 100], ['Ürün 4', 10], ['Ürün 5', 6]]],
      [2, [null, 'Arka depo'], [['Ürün 3', 30]]],
      [3, [null], [['Ürün 4', 2]]],
      [11, [null], [['Ürün 3', 68], ['Ürün 4', 8], ['Ürün 5', 0]]],
      [4, [null], [['Ürün 4', 5]]],
    ]);
    expect(l.map((b) => b.ayni.map((x) => [x.belge, x.eksik]))).toEqual([
      [[2, true], [3, true], [11, true], [4, true], [31, false]],
      [[1, true], [11, true], [31, false]],
      [[1, true], [11, true], [4, true]],
      [[1, true], [2, true], [3, true], [4, true], [31, false]],
      [[1, true], [3, true], [11, true]],
    ]);
    expect(l[0]!.ayni.at(-1)).toEqual({ belge: 31, tur: 'mal_kabul', at: k.uygulanan(31)!.appliedAt, eksik: false });
    expect(l.some((b) => b.silindi || b.satisEksik)).toBe(false);
  });

  it.each([
    ['mal kabul ve sayım', async () => {
      await fis(1, 'mal_kabul', [[3, 100]]);
      await say(11, [[3, 100]]);
    }, [[3, 100]], [200, 0, 0]],
    ['satıştan sonra sayım, sayılmayanlar sıfırlanır', async () => {
      await k.gunAc();
      await fis(1, 'mal_kabul', [[3, 100], [4, 5]]);
      await k.satis([[3, 4]]);
      await say(11, [[3, 96]], { sifirla: true });
    }, [[3, 96]], [192, 0, 0]],
    ['yalnız açılış sayımı', () => say(11, [[3, 40]]), [[3, 40]], [80, 0, 0]],
    ['mal kabul ve transfer, iki mal kabulle yeniden', async () => {
      await fis(1, 'mal_kabul', [[3, 100]]);
      await fis(2, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    }, [[3, 70], [3, 30, DEPO]], [140, 60, 0]],
  ] as [string, () => Promise<void>, [number, number, number?][], number[]][])('yeniden yazılan malın eskisi de işaretlenirse önizleme iki kez yazılan adedi gösterir: %s', async (_ad, kur, yeniden, sonra) => {
    await kur();
    await eskiBitirme();
    let id = 31;
    for (const [no, adet, depo] of yeniden) await k.fis(id++, 'mal_kabul', [[no, adet]], depo ? { depo } : {});
    await geriGetir((await eksik()).map((x) => x.belge));
    expect([magazada(3), k.depoda(3), k.bakiye(4)]).toEqual(sonra);
  });

  it('yeniden yazılan mal sonradan sayılmışsa eski belgeler geri gelince de adet sayılan kalır', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 100]]);
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await say(32, [[3, 98]]);
    await geriGetir([1, 11]);
    expect(k.bakiye(3)).toBe(98);
  });

  describe('sonraki sayım kasadaysa: saydığı mal sayıldığı gibi kalır, saymadığı belgeyle gelir', () => {
    it('yalnız bir ürün yeniden sayılmış, eski sayım bütün mağazayı saymıştı', async () => {
      await say(11, [[3, 68], [4, 13], [5, 7]], { sifirla: true });
      await eskiBitirme();
      await say(21, [[3, 66]], { bolum: [3] });
      expect([3, 4, 5].map(k.bakiye)).toEqual([66, 0, 0]);
      await geriGetir([11]);
      expect([3, 4, 5].map(k.bakiye)).toEqual([66, 13, 7]);
    });

    it('satış alanı yeniden sayılmış, malın bir kısmı depodaydı', async () => {
      await fis(1, 'mal_kabul', [[3, 100], [4, 10]]);
      await fis(2, 'transfer', [[3, 30], [4, 4]], { hedefDepo: DEPO });
      await eskiBitirme();
      await say(21, [[3, 70], [4, 6]], { sifirla: true });
      await geriGetir([1, 2]);
      expect([3, 4].map((x) => [magazada(x), k.depoda(x)])).toEqual([[70, 30], [6, 4]]);
    });

    it('sayım başka yerdeyse belgenin yerini belirlemez', async () => {
      await fis(1, 'mal_kabul', [[3, 100]], { depo: DEPO });
      await eskiBitirme();
      await say(21, [[3, 100]]);
      await geriGetir([1]);
      expect([magazada(3), k.depoda(3)]).toEqual([100, 100]);
    });
  });

  it('yalnız işaretlenen belgeler gelir: malı yeniden yazılan ürün olduğu gibi kalır', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(5, 'mal_kabul', [[4, 10]]);
    await fis(6, 'cikis', [[4, 1]]);
    await say(11, [[4, 8]], { bolum: [4] });
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await say(32, [[4, 8]], { bolum: [4] });
    await geriGetir([5, 6, 11]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 8]);
  });

  it('eski sayımın yalnız bir kısmını sonraki canlı sayım kapsıyorsa kalanı eski sayımın saydığıdır', async () => {
    await fis(1, 'mal_kabul', [[3, 20], [4, 10]]);
    await say(11, [[3, 20], [4, 8]]);
    await eskiBitirme();
    await say(21, [[3, 15]], { bolum: [3] });
    await geriGetir([1, 11]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([15, 8]);
  });

  it('kaybolan belgelerden yalnız biri işaretlenirse öbürlerinin yerine yazılan düzeltme kalır', async () => {
    await fis(1, 'mal_kabul', [[3, 100], [4, 5]]);
    const don = k.kaydet();
    await fis(10, 'mal_kabul', [[3, 20]]);
    await say(11, [[3, 70]]);
    await fis(12, 'mal_kabul', [[4, 5]]);
    veritabaniniDondur(don);
    await fis(31, 'cikis', [[3, 30]]);
    await geriGetir([12]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([70, 10]);
  });

  it('çıkış ve transfer yeniden yazılmışsa eksik olan yalnız mal kabuldür', async () => {
    await fis(1, 'mal_kabul', [[3, 100], [4, 10]]);
    await fis(2, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    await fis(3, 'cikis', [[4, 2]]);
    await eskiBitirme();
    await fis(32, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    await fis(33, 'cikis', [[4, 2]]);
    await geriGetir([1]);
    expect([magazada(3), k.depoda(3), k.bakiye(4)]).toEqual([70, 30, 8]);
  });

  it('yeniden yazılan mal da kasada yoksa yalnız yenisi getirilebilir', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(2, 'cikis', [[3, 1]]);
    await eskiBitirme();
    const don = k.kaydet();
    await fis(31, 'mal_kabul', [[3, 100]]);
    veritabaniniDondur(don);
    await geriGetir([31]);
    expect(k.bakiye(3)).toBe(100);
  });

  it('kasada olmayan ürün ve depo belgenin bütününü bekletir; ürün gelince belge seçilebilir', async () => {
    await gecmis();
    await eskiBitirme();
    const P = k.schema.products;
    k.db.update(P).set({ extId: 'r999' }).where(eq(P.id, k.u[5]!)).run();
    // Kasanın bildiği depolar listeyle birlikte yenilenir: bu depo panelin listesinde de yok
    k.panel.arsiv[1]!.hedefDepo = 77;
    expect((await eksik()).map((b) => [b.belge, b.durum, b.yerler, b.satirlar.filter((x) => x.yok).map((x) => x.name)])).toEqual([
      [1, 'urun_yok', [null], ['#5']],
      [2, 'depo_yok', [null, '#77'], []],
      [3, 'hazir', [null], []],
      [11, 'urun_yok', [null], ['#5']],
      [4, 'hazir', [null], []],
    ]);
    await ret(() => onizle([1]), 409, 'geri_degisti');
    await ret(() => getir({ belgeler: [1, 3], parmak: 'x' }), 409, 'geri_degisti');
    k.db.update(P).set({ extId: 'r5' }).where(eq(P.id, k.u[5]!)).run();
    k.panel.arsiv[1]!.hedefDepo = DEPO;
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

  it('okunamayan sayımın türü yine söylenir', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 90]]);
    await eskiBitirme();
    k.panel.arsiv[1] = { ...k.panel.arsiv[1]!, kapsam: 'yeni_kapsam' };
    expect((await eksik()).map((b) => [b.belge, b.tur, b.durum, b.satirlar.length])).toEqual([[1, 'mal_kabul', 'hazir', 1], [11, 'sayim', 'okunamadi', 0]]);
  });

  it('kasanın uygulamadığı satır geri gelirken de yazılmaz', async () => {
    await fis(1, 'mal_kabul', [[3, 10], [10, 4]]);
    k.panel.arsiv[0]!.uygulanmayan = [[10, 'hizmet']];
    await eskiBitirme();
    await geriGetir([1]);
    expect([k.satirlari(1, 3), k.satirlari(1, 10)]).toEqual([[10], []]);
  });
});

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

describe('rastgele geçmiş', () => {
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

  /**
   * Birden çok kayıp (yedeğe dönüş, eski bitirme, altındaki satışı düzeltilmeden silinen sayım), arada yeni belgeler ve
   * satışlar, rastgele işaretlenen belgeler; bazen önizlemeden sonra da satış yapılır. `geriGetir` her seferinde bakar:
   * önizlemenin "sonra"sı, her ürün ve her yerde onaydan sonraki adettir
   */
  it.each(Array.from({ length: Number(process.env.GECMIS ?? 40) }, (_, i) => 71 + i))('rastgele geçmiş ve seçim: önizlenen adet onaydan sonraki adettir, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    const n = (en: number) => Math.floor(r() * en);
    const acikGun = () => k.db.select().from(k.schema.businessDays).all().some((g) => g.closedAt == null);
    async function sat() {
      if (acikGun()) await k.gunKapat();
      k.ertesiGun();
      await k.h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0, reason: 'Örnek' });
      await k.satis([[3, 1 + n(3)], [4 + n(2), 1 + n(3)]]);
    }
    const yedekler = [k.kaydet()];
    let id = 0;
    for (let kayip = 0, kac = 2 + n(3); kayip < kac; kayip++) {
      for (let i = 0; i < 1 + n(3); i++) {
        if (r() < 0.4) await sat();
        await belgeEkle(r, ++id);
        if (r() < 0.4) yedekler.push(k.kaydet());
      }
      const nasil = r();
      if (nasil < 0.3 && k.ayar.getSettings().liveSince == null) await eskiBitirme();
      else if (nasil < 0.5) {
        k.tx((t) => void t.run(sql`delete from stock_moves where type = 'satis'`));
        bakiyeleriKur();
        denetim('day.delete', {});
      } else veritabaniniDondur(yedekler[n(yedekler.length)]!);
      if (r() < 0.6) await belgeEkle(r, ++id);
      const l = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
      const secilen = l.belgeler.filter(() => r() < 0.5).map((b) => b.belge);
      if (secilen.length || l.onarim || l.kararsiz) await geriGetir(secilen, r() < 0.4 ? sat : undefined);
      k.ilerle();
    }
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
  /** Sunucu açılırken geri yüklemenin sonucu okunur, ilk bağlantı sorusunda belgeler panelle karşılaştırılır */
  async function yuklemeSonucunuOku() {
    mkdirSync(join(process.env.ASILPOS_DATA_DIR!, 'geri-yukle'), { recursive: true });
    writeFileSync(sonYukleme(), JSON.stringify({ at: k.simdi(), pathname: 'ornek.db', copy: 'onceki.db' }));
    k.ilerle();
    (await import('../server/sync/yedek')).recordRestoreResult();
    await k.soru();
  }
  const arsivOkundu = () => k.panel.istekler.some((i) => i.yol === 'stok/uygulananlar');
  /** Deneme sürerken yedeğe dönülür: yedekten sonraki mal kabul ve sayım kasada yoktur */
  async function denemedeDon() {
    await fis(1, 'mal_kabul', [[3, 100]]);
    const don = k.kaydet();
    await fis(2, 'mal_kabul', [[4, 10]]);
    await say(11, [[3, 98], [4, 10]]);
    veritabaniniDondur(don);
    await yuklemeSonucunuOku();
  }
  async function temizBaslangic() {
    const T = '/admin/deneme/temiz-baslangic';
    const { parmak } = await k.h.ok<{ parmak: string }>('patron', 'GET', T);
    await k.h.ok('patron', 'POST', T, { pin: PINS.patron, newPin: YENI_PIN, stokSil: true, soz: TEMIZ_SOZLERI.tr, parmak });
    k.panel.belgeler = [];
    k.ilerle();
  }

  it('deneme sürerken kaybolan sayım ve mal kabul de kırmızı uyarıda; geri gelince uyarı kalkar', async () => {
    await denemedeDon();
    expect((await kart()).eksik).toEqual([2, 11]);
    expect((await eksik()).map((b) => [b.belge, b.egitim])).toEqual([[2, true], [11, true]]);
    await geriGetir([2, 11]);
    expect((await kart()).eksik).toBeUndefined();
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([98, 10]);
  });

  it('uyarı dururken deneme stok korunarak bitirilirse uyarı sonraki karşılaştırmada da kalır', async () => {
    await denemedeDon();
    const B = '/admin/deneme/bitir-stoklu';
    const { parmak } = await k.h.ok<{ parmak: string }>('patron', 'GET', B);
    await k.h.ok('patron', 'POST', B, { pin: PINS.patron, newPin: YENI_PIN, parmak, gordum: true });
    k.ilerle();
    k.ayar.setSyncState('stok.eksik', { ...k.ayar.getSyncState<Record<string, unknown>>('stok.eksik'), build: -1 });
    k.panel.istekler = [];
    await k.soru();
    expect(arsivOkundu()).toBe(true);
    expect((await kart()).eksik).toEqual([2, 11]);
  });

  it('temiz başlangıçtan önceki yedeğe dönülünce deneme yine sürer: yedekten sonraki deneme belgesi uyarıda, pencere silinmeyi de söyler', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    const don = k.kaydet();
    await fis(2, 'mal_kabul', [[4, 10]]);
    await temizBaslangic();
    await k.soru();
    veritabaniniDondur(don);
    await yuklemeSonucunuOku();
    expect((await kart()).eksik).toEqual([2]);
    expect((await eksik()).map((b) => [b.belge, b.silindi, b.satisEksik])).toEqual([[2, true, true]]);
  });

  it('temiz başlangıç uyarıyı hemen siler, silinen deneme belgeleri sonraki karşılaştırmada da uyarı vermez', async () => {
    await denemedeDon();
    expect((await kart()).eksik).toEqual([2, 11]);
    await temizBaslangic();
    expect((await kart()).eksik).toBeUndefined();
    k.panel.istekler = [];
    await k.soru();
    expect(arsivOkundu()).toBe(true);
    expect((await kart()).eksik).toBeUndefined();
    expect((await eksik()).map((b) => [b.belge, b.silindi])).toEqual([[1, true], [2, true], [11, true]]);
  });

  it('temiz başlangıçtan sonra eksik gerçek belge yeniden uyarıya girer', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    const don = k.kaydet();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[4, 7]]);
    veritabaniniDondur(don);
    await yuklemeSonucunuOku();
    expect((await kart()).eksik).toEqual([31]);
    await temizBaslangic();
    expect((await kart()).eksik).toBeUndefined();
    await k.soru();
    expect((await kart()).eksik).toEqual([31]);
  });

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

    await yuklemeSonucunuOku();
    expect((await kart()).eksik).toEqual([5, 22]);
    expect((await eksik()).map((b) => [b.belge, b.egitim, b.durum])).toEqual([[5, false, 'hazir'], [22, false, 'hazir']]);
    await geriGetir([5, 22]);
    expect((await kart()).eksik).toBeUndefined();
    expect([defter().bakiyeler, defter().belgeler.map((b) => b.slice(0, 4))]).toEqual([once.bakiyeler, once.belgeler.map((b) => b.slice(0, 4))]);
  });

  it('denemenin bitişinden önceki yedeğe dönülmüş: eskisi kasada dururken yalnız öbür belge getirilebilir', async () => {
    await fis(1, 'mal_kabul', [[3, 100], [4, 6]]);
    const don = k.kaydet();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await fis(32, 'mal_kabul', [[5, 7]]);
    veritabaniniDondur(don);
    expect((await eksik()).map((b) => [b.belge, b.ayni.map((x) => [x.belge, x.eksik])])).toEqual([[31, [[1, false]]], [32, []]]);
    await geriGetir([32]);
    expect([k.bakiye(3), k.bakiye(4), k.bakiye(5)]).toEqual([100, 6, 7]);
  });

  it('aynı yedeğe iki kez dönülmüş: arada yeniden yazılan mal tek başına getirilebilir', async () => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 100]]);
    veritabaniniDondur(don);
    await fis(31, 'mal_kabul', [[3, 100]]);
    veritabaniniDondur(don);
    expect(await numaralar()).toEqual([1, 11, 31]);
    await geriGetir([31]);
    expect(k.bakiye(3)).toBe(100);
  });

  it('yedekten sonraki satışlar kasada yoktur: belge bunu söyler, adet belgenin yazdığıdır', async () => {
    await k.gunAc();
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    expect(k.bakiye(3)).toBe(95);
    veritabaniniDondur(don);
    expect((await eksik())[0]).toMatchObject({ belge: 1, satisEksik: false });
    denetim('yedek', { appliedAt: k.simdi() });
    expect((await eksik())[0]).toMatchObject({ belge: 1, satisEksik: true });
    await geriGetir([1]);
    expect(k.bakiye(3)).toBe(100);
  });

  describe('eskisi kasaya dönmüş, yenisi eksik', () => {
    /** #1 uygulanır; veritabanı ondan önceye, sonra #1'li yedeğe döner. `arada`: ondan önceki veritabanında olan */
    async function ikiYukleme(arada: () => Promise<unknown>) {
      const bos = k.kaydet();
      await fis(1, 'mal_kabul', [[3, 20], [4, 5]]);
      const b = k.kaydet();
      veritabaniniDondur(bos);
      await arada();
      veritabaniniDondur(b);
    }

    it('arada yapılan sayım geri gelince adet onun saydığıdır', async () => {
      await ikiYukleme(async () => {
        await say(2, [[3, 18], [4, 5]]);
        await fis(3, 'cikis', [[3, 1]]);
      });
      await geriGetir([2, 3]);
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([17, 5]);
    });

    it('başka yerin sayımı kasadaki malı düzeltmez', async () => {
      await ikiYukleme(() => say(2, [[3, 20]], { depo: DEPO }));
      await geriGetir([2]);
      expect([magazada(3), k.depoda(3)]).toEqual([20, 20]);
    });
  });

  describe('iki kez uygulanmış mal, ikisi de kasada yok', () => {
    async function ikiKayip(ilk: () => Promise<unknown>, sonra: () => Promise<unknown>) {
      const don = k.kaydet();
      for (const uygula of [ilk, sonra]) {
        await uygula();
        veritabaniniDondur(don);
      }
    }

    it.each([[[2]], [[1, 2]]])('iki tam sayım: sonraki sayılanı belirler (seçilen %j)', async (secilen) => {
      await ikiKayip(() => say(1, [[3, 40], [4, 10]], { sifirla: true }), () => say(2, [[3, 38], [4, 10]], { sifirla: true }));
      await geriGetir(secilen);
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([38, 10]);
    });

    it.each([[[2], 40], [[1, 2], 80]])('iki mal kabul: adet işaretlenenlerin toplamıdır (seçilen %j)', async (secilen, adet) => {
      await ikiKayip(() => fis(1, 'mal_kabul', [[3, 40]]), () => fis(2, 'mal_kabul', [[3, 40]]));
      await geriGetir(secilen);
      expect(k.bakiye(3)).toBe(adet);
    });
  });

  it('geri getirilen belgeler sonraki geri yüklemede yine kaybolursa yeniden gelir; belge günlüğü hangisinin ne zaman kasada olduğunu yazar', async () => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(2, 'mal_kabul', [[3, 20]]);
    veritabaniniDondur(don);
    await fis(5, 'mal_kabul', [[3, 7]]);
    await geriGetir([1, 2]);
    veritabaniniDondur(don);
    await geriGetir([1, 2, 5]);
    expect(k.bakiye(3)).toBe(127);
    await fis(6, 'cikis', [[4, 1]]);
    expect(JSON.parse(readFileSync(gunluk(), 'utf8'))).toMatchObject({ donemler: [{ belgeler: [1], sonra: [2] }, { belgeler: [], sonra: [5] }, { belgeler: [1, 2, 5], sonra: [] }, { belgeler: [], sonra: [] }, { belgeler: [1, 2, 5], sonra: [6] }] });
  });

  it.each([
    ['mal kabul', () => fis(2, 'mal_kabul', [[3, 10]]), () => fis(31, 'mal_kabul', [[3, 10]]), 30, 40],
    ['stok çıkışı', () => fis(2, 'cikis', [[3, 4]]), () => fis(31, 'cikis', [[3, 4]]), 16, 12],
  ] as [string, () => Promise<void>, () => Promise<void>, number, number][])('elle geri getirme yedekle geri alınabilir: %s', async (_ad, kaybolan, yenisi, raf, iki) => {
    await fis(1, 'mal_kabul', [[3, 20]]);
    const don = k.kaydet();
    await kaybolan();
    veritabaniniDondur(don);
    await yenisi();
    const once = k.kaydet();
    await geriGetir([2]);
    expect(k.bakiye(3)).toBe(iki);
    veritabaniniDondur(once);
    expect([k.bakiye(3), await numaralar()]).toEqual([raf, [2]]);
  });

  it('bozuk ya da yazılamayan belge günlüğü ne belgeyi ne geri getirmeyi durdurur', async () => {
    mkdirSync(join(gunluk(), '..'), { recursive: true });
    writeFileSync(gunluk(), '{"donemler": [{');
    await fis(1, 'mal_kabul', [[3, 100]]);
    expect(JSON.parse(readFileSync(gunluk(), 'utf8'))).toMatchObject({ donemler: [{ belgeler: [1], sonra: [] }] });
    rmSync(gunluk());
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    mkdirSync(gunluk());
    try {
      await fis(2, 'mal_kabul', [[4, 5]]);
      await eskiBitirme();
      await geriGetir([1, 2]);
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 5]);
      expect(sessiz).toHaveBeenCalled();
    } finally {
      sessiz.mockRestore();
      rmSync(gunluk(), { recursive: true });
      rmSync(`${gunluk()}.part`, { force: true });
    }
  });

  /**
   * Kasanın saati `ms` ileriymiş gibi: defterde duran belge ve hareketler o kadar ileri tarihli, paneldeki anlar doğru.
   * `bilir` false: o günleri saat dönemlerini yazmayan sürüm yaşamış, dönemler yalnız sonraki saati bilir
   */
  const saatIleriydi = (ms: number, bilir = true) =>
    k.tx((t) => {
      t.run(sql`update stock_docs_applied set applied_at = applied_at + ${ms}`);
      t.run(sql`update stock_moves set at = at + ${ms}, effective_at = effective_at + ${ms}`);
      const D = k.schema.stockDocsApplied;
      const kay = <T extends unknown[]>(r: T) => r.map((x, i) => (i === 3 && x !== null ? (x as number) + ms : x)) as T;
      for (const b of t.select().from(D).all()) {
        if (b.detail) t.update(D).set({ detail: { ...b.detail, bitti: b.detail.bitti + ms, satirlar: b.detail.satirlar.map(kay), reddedilen: b.detail.reddedilen?.map(kay) ?? null } }).where(eq(D.panelDocId, b.panelDocId)).run();
      }
      if (!bilir) return;
      const d = k.ayar.getSyncState<{ saatFarki: number; saatlerFarki?: number; saatler: { fark: number; ilk: { belge: number }; son: { belge: number } }[] }>('stok.belgeler')!;
      const olcum = <T extends { belge: number }>(o: T) => ({ ...o, belge: o.belge && o.belge + ms });
      k.ayar.setSyncState('stok.belgeler', { ...d, saatFarki: d.saatFarki - ms, saatlerFarki: d.saatFarki - ms, saatler: d.saatler.map((x) => ({ ...x, fark: x.fark - ms, ilk: olcum(x.ilk), son: olcum(x.son) })) });
    });
  /** Belgelerin defterdeki sırası */
  const siradakiler = () => [...k.db.select().from(k.schema.stockDocsApplied).all()].sort((a, b) => a.sira! - b.sira! || a.appliedAt - b.appliedAt || a.panelDocId - b.panelDocId).map((b) => b.panelDocId);

  it.each([
    [[[3, 4, 5]], true],
    [[[4], [3, 5]], true],
    [[[5], [3], [4]], true],
    [[[3, 4, 5]], false],
    [[[4], [3, 5]], false],
    [[[5], [3], [4]], false],
  ])('kasanın saati sonradan düzelmişse de belgeler kendilerinden sonraki canlı sayımın önünde kalır (%j, dönemler biliniyor: %s)', async (seferler, bilir) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30]]);
    await fis(5, 'mal_kabul', [[3, 40]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000, bilir);
    k.ilerle(10 * 60_000);
    await say(21, [[3, 100]]);
    for (const s of seferler) {
      await geriGetir(s);
      expect(k.bakiye(3)).toBe(100);
      k.ilerle();
    }
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 7]);
    expect(siradakiler()).toEqual([2, 3, 4, 5, 21]);
  });

  it.each([21, 22, 23, 24, 25, 26].flatMap((t): [number, boolean][] => [[t, true], [t, false]]))('saat düzelmişken rastgele geçmiş panelin sırasıyla gelir, sonraki sayımın bulduğu adet değişmez; tohum %i, dönemler biliniyor: %s', async (tohum, bilir) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 3; id++) await belgeEkle(r, id);
    const don = k.kaydet();
    for (let id = 4; id <= 8; id++) await belgeEkle(r, id);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000, bilir);
    await say(31, [[3, 40], [4, 50], [5, 60]]);
    const once = [3, 4, 5].map(magazada);
    const ids = karistir(r, (await eksik()).map((b) => b.belge));
    const bol = 1 + Math.floor(r() * 4);
    await geriGetir(ids.slice(0, bol));
    k.ilerle();
    await geriGetir(ids.slice(bol));
    expect(siradakiler()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 31]);
    expect([3, 4, 5].map(magazada)).toEqual(once);
  });

  it.each([-1, 1])('saat %i saat şaşıkken yazılmış yedeğe dönüldü: geri gelen mal, saat düzelince yapılan sayımdan önce kalır', async (saat) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    k.ilerle(3 * 60 * 60_000);
    await fis(3, 'mal_kabul', [[3, 20]]);
    veritabaniniDondur(don);
    saatIleriydi(saat * 60 * 60_000);
    k.ilerle(10 * 60_000);
    await say(21, [[3, 20]]);
    await geriGetir([3]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([20, 7]);
    expect(siradakiler()).toEqual([2, 3, 21]);
  });

  it.each([
    [-1, 10, 50, [3, 4]],
    [-1, 10, 50, [4, 3]],
    [1, -5, 0, [3, 4]],
    [1, -5, 0, [4, 3]],
  ])('saat %i saat şaşıkken yazılmış yedeğe dönüldü, belgelerden %i dk sonra %i sayıldı: belgeler ayrı seferlerde de doğru yere gelir (%j)', async (saat, dakika, sayilan, seferler) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    k.ilerle(3 * 60 * 60_000);
    const ilk = k.simdi() + dakika * 60_000;
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30]]);
    veritabaniniDondur(don);
    saatIleriydi(saat * 60 * 60_000);
    k.ilerle(10 * 60_000);
    await say(21, [[3, sayilan]], dakika < 0 ? { an: ilk } : {});
    for (const b of seferler) {
      await geriGetir([b]);
      k.ilerle();
    }
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([50, 7]);
    expect(siradakiler()).toEqual([2, 3, 4, 21]);
  });

  it.each([
    [-1, 10, 30, [3, 4]],
    [1, -5, 0, [3, 4]],
    [-1, 10, 30, [4, 3]],
  ])('saat %i saat şaşıkken yazılmış yedeğe dönüldü, belgelerden %i dk sonra %i sayıldı: hareketi olmayan belge önce gelse de yanındaki doğru yere gelir (%j)', async (saat, dakika, sayilan, seferler) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    k.ilerle(3 * 60 * 60_000);
    const ilk = k.simdi() + dakika * 60_000;
    await fis(3, 'mal_kabul', [[10, 1]]);
    // Tek satırı hizmet: kasa hareket yazmaz, panel satırı uygulanmadı diye saklar
    Object.assign(k.panel.arsiv.at(-1)!, { uygulanmayan: [[10, 'hizmet']] });
    await fis(4, 'mal_kabul', [[3, 30]]);
    veritabaniniDondur(don);
    saatIleriydi(saat * 60 * 60_000);
    k.ilerle(10 * 60_000);
    await say(21, [[3, sayilan]], dakika < 0 ? { an: ilk } : {});
    for (const b of seferler) {
      await geriGetir([b]);
      k.ilerle();
    }
    expect(k.db.select().from(k.schema.stockMoves).all().filter((m) => m.ref === '3')).toEqual([]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([30, 7]);
  });

  it('saat ileriyken sayılmış, sonra düzelmiş: sayımın okutmasından sonraki mal kabul geri gelince sayılanın üstüne eklenir', async () => {
    await fis(2, 'mal_kabul', [[3, 10]]);
    const don = k.kaydet();
    k.ilerle(3 * 60 * 60_000);
    const ilk = k.simdi() - 5 * 60_000;
    await fis(3, 'mal_kabul', [[3, 20]]);
    veritabaniniDondur(don);
    await say(21, [[3, 10]], { an: ilk });
    saatIleriydi(60 * 60_000);
    k.ilerle(10 * 60_000);
    await geriGetir([3]);
    expect(k.bakiye(3)).toBe(30);
  });

  it.each([true, false])('saat düzelmişken belge kendisinden önceki canlı sayımın da önüne geçmez (dönemler biliniyor: %s)', async (bilir) => {
    await say(11, [[3, 50]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30], [4, 2]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000, bilir);
    await say(21, [[4, 2]], { bolum: [4] });
    await geriGetir([3, 4]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 2]);
    expect(siradakiler()).toEqual([11, 3, 4, 21]);
  });

  it.each([true, false])('saat düzeldikten sonra kasada belge yoksa geri gelen mal sonraki sayımda beklenen adettedir (dönemler biliniyor: %s)', async (bilir) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000, bilir);
    await geriGetir([3, 4]);
    expect(siradakiler()).toEqual([2, 3, 4]);
    k.ilerle();
    await say(21, [[3, 50]]);
    expect([k.bakiye(3), k.satirlari(21, 3)]).toEqual([50, [0]]);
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

it('sonucu panele giden sayım onaylanmadan belge geri gelirse sayım uygulanmaz, yeniden hesaplanır', async () => {
  await fis(1, 'mal_kabul', [[4, 10]]);
  await eskiBitirme();
  const kod = (x: number, ...y: number[]) => [x, null, null, ...y];
  const t = k.ilerle();
  const ortak = { id: 21, tur: 'sayim', kapsam: 'tam', acilis: false, bitti: iso(t) };
  const kasada = (surum: number) => ({ ...ortak, surum, durum: 'kasada', satirlar: [kod(3, 7, t, t)] });
  const onayli = (surum: number, sifirla: (number | null)[][]) => ({ ...ortak, surum, durum: 'onaylandi', onaylandi: iso(k.simdi()), onaylayan: 'Onaylayan', egitim: false, sayilmayanlar: 'sifirla', satirlar: [kod(3, 7, t, 7)], sifirla });
  await k.liste(kasada(1));
  expect(k.giden('belge/sonuc').at(-1)).toMatchObject({ belge: 21, sayilmayanlar: [] });
  k.ilerle();
  await geriGetir([1]);
  k.ilerle();
  await k.liste(onayli(2, []));
  expect(k.uygulanan(21)).toBeUndefined();
  expect(k.giden('belge/durum').at(-1)).toMatchObject({ belge: 21, neden: 'yeniden_hesap', sayi: 1 });
  // Panel sayımı geri verir: yeni sonuç geri gelen malı da yazar, onaylanınca uygulanır
  k.ilerle();
  await k.liste(kasada(3));
  expect(k.giden('belge/sonuc').at(-1)).toMatchObject({ belge: 21, surum: 3, sayilmayanlar: [[4, 10]] });
  k.ilerle();
  await k.liste(onayli(4, [kod(4, 10)]));
  expect([k.uygulanan(21)?.isaret, k.bakiye(3), k.bakiye(4)]).toEqual([4, 7, 0]);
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
    expect(onizleme).toMatchObject({ onarim: 2, degisen: 1, liste: [{ name: 'Ürün 3', once: 97, sonra: 90, sifirlandi: false }] });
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
    expect(o).toMatchObject({ liste: [{ name: 'Ürün 3', belirsiz: true }] });
    await ret(() => getir({ belgeler: [], parmak: o.parmak, gordum: false }), 409, 'geri_liste_gorulmedi');
  });

  it('panelin arşivinde olmayan sayım onarılmaz, sayısı söylenir', async () => {
    await bozuk();
    k.panel.arsiv = k.panel.arsiv.filter((b) => b.id !== 11);
    expect(await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL)).toMatchObject({ onarim: 1, onarilamayan: 1 });
  });

  const durum = async () => {
    const { onarim, kararsiz, onarilamayan } = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
    return [onarim, kararsiz, onarilamayan];
  };

  it('karar verilemeyen ürünü kalan sayım düzeltildi sayılmaz; panelin kaydı düzelince onarılır', async () => {
    await bozuk();
    const farkYaz = (fark: number) => {
      const kayit = k.panel.arsiv.find((b) => b.id === 11)!;
      kayit.satirlar = (kayit.satirlar as unknown[][]).map((s) => (s[0] === 4 ? [...s.slice(0, 5), fark] : s));
    };
    farkYaz(1);
    expect(await durum()).toEqual([1, 1, 0]);
    const { sonuc } = await geriGetir([]);
    expect(sonuc).toMatchObject({ onarim: 1, kararsiz: 1, degisen: 1 });
    expect(k.bakiye(3)).toBe(90);
    const kayit = k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'stok.geri_getir')!;
    expect([kayit.message.includes('; 1 sayım onarıldı,'), kayit.data!.onarilan]).toEqual([true, [12]]);

    // Yalnız kalan ürün listelenir: düzeltilen ürünün paneldeki farkı eski olsa da yeniden sorulmaz
    expect(await durum()).toEqual([0, 1, 0]);
    const o = (await onizle([])).json;
    expect(o).toMatchObject({ onarim: 0, degisen: 0, liste: [{ name: 'Ürün 4', belirsiz: true }] });
    farkYaz(0);
    expect(await durum()).toEqual([1, 0, 0]);
    await geriGetir([]);
    expect([await durum(), k.bakiye(3), k.bakiye(4)]).toEqual([[0, 0, 0], 90, 10]);
  });

  it('sayımda bulunmayan ürün onarımda sıfırlanırsa önizlemede yazar', async () => {
    await k.gunAc();
    await fis(1, 'mal_kabul', [[3, 10], [5, 3]]);
    await k.satis([[5, 3]]);
    await say(11, [[3, 10]], { sifirla: true });
    await k.gunKapat();
    k.ilerle();
    k.tx((t) => void t.run(sql`delete from stock_moves where type = 'satis'`));
    bakiyeleriKur();
    denetim('day.delete', {});
    expect(k.bakiye(5)).toBe(3);
    const { onizleme } = await geriGetir([]);
    expect(satirlar(onizleme)).toEqual([['Ürün 5', null, 3, 0, 'sıfır']]);
    expect(k.bakiye(5)).toBe(0);
  });
});

describe('sayımı bozmayan silme', () => {
  const GUN = '2026-12-10';
  const durum = async () => {
    const { onarim, kararsiz, onarilamayan } = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
    return [onarim, kararsiz, onarilamayan];
  };
  const silindi = (data: Record<string, unknown>) => denetim('day.delete', { dayId: '', date: GUN, zNo: 1, counts: { orders: 0 }, ...data });
  const satislariSil = () => {
    k.tx((t) => void t.run(sql`delete from stock_moves where type = 'satis'`));
    bakiyeleriKur();
  };
  /** Hareket numaraları baştan: tablo boşken yeni kasa gibi */
  const yeniNumara = () => k.db.run(sql`delete from sqlite_sequence where name = 'stock_moves'`);
  beforeEach(async () => {
    // Sayımın altından silinmiş bir satış var: numarası eksik
    await k.gunAc();
    await k.satis([[6, 1]]);
    satislariSil();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 100]]);
  });

  it.each([
    ['gün silme', (gun: { id: string; date: string }) => silindi({ dayId: gun.id, date: gun.date, counts: { orders: 1 } })],
    ['geçişi tamamlama', (gun: { date: string }) => denetim('deneme.bitir', { finalize: true, purged: { days: 1, from: gun.date, to: gun.date, orders: 1 } })],
  ])('gün sayımdan önce açılmış, satışlarının hepsi sayımdan sonraysa sayım bozulmamıştır (%s)', async (_ad, sil) => {
    k.tx((t) => {
      for (const ad of STOK_TABLOLARI) t.run(sql`delete from ${sql.identifier(ad)}`);
    });
    yeniNumara();
    k.panel.arsiv = [];
    const P = k.schema.products;
    const bagla = (extId: string | null) => k.db.update(P).set({ extId, extSource: extId ? 'panel' : null }).where(eq(P.id, k.u[5]!)).run();
    await fis(2, 'mal_kabul', [[3, 100], [5, 10]]);
    bagla(null);
    await say(12, [[3, 100]], { sifirla: true });
    await k.satis([[3, 5]]);
    const gun = await k.gunKapat();
    satislariSil();
    sil(gun);
    bagla('r5');
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).run();
    expect([await durum(), k.bakiye(3), k.bakiye(5)]).toEqual([[0, 0, 0], 100, 10]);
    await ret(() => onizle([]), 422, 'geri_secim_yok');
  });

  it('altından satış silinmiş eski sayımda, ürünün o gün dışarıda bırakılmış olabileceği bilinmez: adedi kalır, liste görülür', async () => {
    const P = k.schema.products;
    const bagla = (extId: string | null) => k.db.update(P).set({ extId, extSource: extId ? 'panel' : null }).where(eq(P.id, k.u[5]!)).run();
    await fis(2, 'mal_kabul', [[5, 10]]);
    await k.satis([[3, 5]]);
    bagla(null);
    await say(12, [[3, 95]], { sifirla: true });
    satislariSil();
    silindi({ counts: { orders: 1 } });
    bagla('r5');
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).run();
    expect(await durum()).toEqual([1, 1, 0]);
    const o = (await onizle([])).json;
    expect(o).toMatchObject({ liste: [{ name: 'Ürün 5', once: 10, sonra: 10, sifirlandi: false, belirsiz: true }, { name: 'Ürün 3', once: 100, sonra: 95, belirsiz: false }] });
    await ret(() => getir({ belgeler: [], parmak: o.parmak, gordum: false }), 409, 'geri_liste_gorulmedi');
    await geriGetir([]);
    expect([k.bakiye(3), k.bakiye(5), await durum()]).toEqual([95, 10, [0, 1, 0]]);
    // Ürün rafta yeniden sayılınca sorulacak bir şey kalmaz
    k.ilerle();
    await say(13, [[5, 9]], { bolum: [5] });
    expect([k.bakiye(5), await durum()]).toEqual([9, [1, 0, 0]]);
  });

  it.each([
    ['satışı olmayan gün', () => silindi({})],
    ['sayımdan sonraki günün satışları', () => silindi({ date: '2099-01-01', counts: { orders: 4 } })],
    ['sayımla aynı tarihte, sayımdan sonra açılan gün', () => silindi({ date: businessDate(k.simdi()), dayId: ulid(k.ilerle()), counts: { orders: 4 } })],
    ['günü olmayan geçiş', () => denetim('deneme.bitir', { finalize: true, purged: { days: 0, from: null, to: null, orders: 0 } })],
  ])('%s: sayım onarılmaz, arşivde olmasa da yeniden saydırılmaz', async (_ad, sil) => {
    sil();
    expect(await durum()).toEqual([0, 0, 0]);
    k.panel.arsiv = [];
    expect(await durum()).toEqual([0, 0, 0]);
  });

  it.each([
    ['satışı olan gün', () => silindi({ counts: { orders: 1 } })],
    ['yalnız iadesi olan gün', () => silindi({ counts: { orders: 0, returns: 1 } })],
    ['satışı olan geçiş', () => denetim('deneme.bitir', { finalize: true, purged: { days: 2, from: GUN, to: '2099-01-01', orders: 3 } })],
    ['kaydında sayılar yazmayan silme', () => denetim('day.delete', {})],
  ])('%s: sayım onarılacaklarda', async (_ad, sil) => {
    sil();
    expect(await durum()).toEqual([1, 0, 0]);
  });

  it('sayım günü panele bağlı olmayan ürünün adedi, zararsız silmeden sonra olduğu gibi kalır', async () => {
    const P = k.schema.products;
    const bagla = (extId: string | null) => k.db.update(P).set({ extId, extSource: extId ? 'panel' : null }).where(eq(P.id, k.u[5]!)).run();
    bagla(null);
    await k.satis([[5, 3]]);
    await say(12, [[3, 100]], { sifirla: true });
    bagla('r5');
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).run();
    silindi({});
    const don = k.kaydet();
    await fis(2, 'mal_kabul', [[4, 1]]);
    veritabaniniDondur(don);
    expect(await durum()).toEqual([0, 0, 0]);
    await geriGetir([2]);
    expect([k.bakiye(5), k.bakiye(3), k.satirlari(12, 5)]).toEqual([-3, 100, []]);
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
    const once = kasaHali();
    const o = (await onizle([1, 4])).json;
    expect(kasaHali()).toEqual(once);
    await ret(() => getir({ belgeler: [1], parmak: o.parmak }), 409, 'geri_degisti');
    k.panel.arsiv[0]!.satirlar = [[3, null, null, 99]];
    await ret(() => getir({ belgeler: [1, 4], parmak: o.parmak }), 409, 'geri_degisti');
    await ret(() => onizle([]), 422, 'geri_secim_yok');
    await ret(() => onizle([777]), 409, 'geri_degisti');
  });

  it('önizlemeden sonra mal yeniden girilirse geri getirme geçmez; liste karşılaştırıldı denmeden hiçbir zaman geçmez', async () => {
    const ilk = (await onizle([1, 3])).json;
    await k.fis(31, 'mal_kabul', [[3, 100]]);
    await ret(() => getir({ belgeler: [1, 3], parmak: ilk.parmak }), 409, 'geri_degisti');
    const o = (await onizlemeIste([1, 3])).json;
    expect(satirlar(o)).toEqual([['Ürün 3', null, 100, 200], ['Ürün 4', null, 0, 8], ['Ürün 5', null, 0, 6]]);
    // İşaret artık her onayda şart, hangi belge olursa olsun
    await ret(() => getir({ belgeler: [1, 3], parmak: o.parmak, gordum: false }), 409, 'geri_liste_gorulmedi');
    expect((await getir({ belgeler: [1, 3], parmak: o.parmak })).status).toBe(200);
    expect([3, 4, 5].map(k.bakiye)).toEqual([200, 8, 6]);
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

it('kendiliğinden karşılaştırma sürerken açılan pencere ve geri getirme kendi arşivini okur, belge listesi istemez', async () => {
  await fis(1, 'mal_kabul', [[3, 10]]);
  await eskiBitirme();
  const { parmak } = (await onizle([1])).json;
  const asil = globalThis.fetch;
  /** İşareti değişmemiş bağlantı sorusu arşivde bekler; `is` o sırada istenir */
  async function surerken<T>(is: () => Promise<T>): Promise<T> {
    k.ayar.setSyncState('stok.eksik', { ...k.ayar.getSyncState<Record<string, unknown>>('stok.eksik'), build: -1 });
    let birak = () => {};
    let basladi = () => {};
    const arsivde = new Promise<void>((r) => (basladi = r));
    let ilk = true;
    globalThis.fetch = (async (i: string, x?: RequestInit) => {
      if (String(i).includes('uygulananlar') && ilk) {
        ilk = false;
        basladi();
        await new Promise<void>((r) => (birak = r));
      }
      return asil(i, x);
    }) as typeof fetch;
    try {
      await k.bd.pullConnections();
      const tur = k.sb.stokBelgeTuru({ neden: 'soru' });
      await arsivde;
      k.panel.istekler = [];
      const sonuc = is();
      setTimeout(birak, 50);
      const r = await sonuc;
      expect((await tur).cekildi).toBe(false);
      return r;
    } finally {
      globalThis.fetch = asil;
    }
  }
  const istekler = () => ['stok/belgeler', 'stok/uygulananlar'].map((yol) => k.panel.istekler.filter((i) => i.yol === yol).length);
  expect((await surerken(() => listele())).status).toBe(200);
  // Biri bekleyen karşılaştırmanın arşivi, biri pencerenin kendisininki; belge listesi istenmez
  expect(istekler()).toEqual([0, 2]);
  expect((await surerken(() => getir({ belgeler: [1], parmak }))).status).toBe(200);
  expect(k.bakiye(3)).toBe(10);
});

describe('temiz başlangıç', () => {
  /** Denemede bir sayım ve mal kabul; temiz başlangıç (kasanın kendi ucuyla); gerçek kullanımda bir sayım */
  async function temizBaslat() {
    const denemede = k.kaydet();
    await say(11, [[4, 40]]);
    await fis(1, 'mal_kabul', [[5, 7]]);
    const T = '/admin/deneme/temiz-baslangic';
    const { parmak } = await k.h.ok<{ parmak: string }>('patron', 'GET', T);
    await k.h.ok('patron', 'POST', T, { pin: PINS.patron, newPin: YENI_PIN, stokSil: true, soz: TEMIZ_SOZLERI.tr, parmak });
    k.panel.belgeler = [];
    k.ilerle();
    await k.soru();
    const don = k.kaydet();
    await say(21, [[3, 100]]);
    return { denemede, don };
  }

  it('bilerek silinen stok söylenir; sonra kaybolan gerçek belgede söylenmez, o tek başına gelir', async () => {
    const { don } = await temizBaslat();
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    expect((await eksik()).map((b) => [b.belge, b.silindi, b.satisEksik])).toEqual([[11, true, true], [1, true, true], [21, false, true]]);
    const o = (await onizle([21])).json;
    const r = await getir({ belgeler: [21], parmak: o.parmak, pin: YENI_PIN });
    expect([r.status, k.bakiye(3), k.bakiye(4), k.bakiye(5)]).toEqual([200, 100, 0, 0]);
  });

  it('veritabanı temiz başlangıçtan öncesine dönse de günlük onu bilir', async () => {
    const { denemede } = await temizBaslat();
    veritabaniniDondur(denemede);
    expect((await eksik()).map((b) => [b.belge, b.silindi])).toEqual([[11, true], [1, true], [21, false]]);
  });
});

describe('kendiliğinden karşılaştırma', () => {
  const arsivIstekleri = () => k.panel.istekler.filter((i) => i.yol === 'stok/uygulananlar' && !i.q.has('belge'));
  const elle = async () => {
    k.ayar.setSyncState('stok.belgeler', { ...k.ayar.getSyncState<Record<string, unknown>>('stok.belgeler'), sonElle: 0 });
    return k.h.ok<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al');
  };

  it('yeni derlemede bir kez, düğmede her seferinde; denemeyi bitirmenin boşalttığı deneme belgesi uyarı vermez', async () => {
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
    expect(await k.h.ok('patron', 'GET', YOL)).toEqual({ acik: false, belgeler: [], onarim: 0, kararsiz: 0, onarilamayan: 0 });
    await ret(() => onizle([1]), 409, 'geri_kapali');
    expect(k.panel.istekler).toEqual([]);
  });
});
