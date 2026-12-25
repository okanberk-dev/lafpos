import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StokBelgeDurumuDTO, StokGeriListesiDTO, StokGeriOnizlemeDTO, StokGeriSonucuDTO } from '@shared/stok-belgesi';
import { businessDate } from '@shared/time';
import { ulid } from '../server/lib/ids';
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
/** Pencerenin önizlemesi: seçilenler ve listede uyarıyla görülenler */
const onizlemeIste = (belgeler: number[], uyarili: number[] = []) => k.h.call<StokGeriOnizlemeDTO & Hatali>('patron', 'POST', `${YOL}/onizle`, { belgeler, uyarili });
/** Pencere önce listeyi okur, önizleme o arşivi kullanır */
const onizle = async (belgeler: number[]) => onizlemeIste(belgeler, ((await listele()).json.belgeler ?? []).filter((b) => b.tekrarOlabilir).map((b) => b.belge));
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
/** Pencerede seçili gelenler */
const varsayilan = async () => (await eksik()).filter((b) => b.durum === 'hazir' && !b.tekrarOlabilir).map((b) => b.belge);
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
    expect(l.belgeler.map((b) => [b.belge, b.tur, b.durum, b.egitim, b.tekrarOlabilir])).toEqual([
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
    expect(onizleme.liste.map((x) => [x.name, x.depo?.name ?? null, x.once, x.sonra, x.neden])).toEqual([['Ürün 3', null, 0, 68, 'belge'], ['Ürün 3', 'Arka depo', 0, 30, 'belge'], ['Ürün 4', null, 0, 13, 'belge']]);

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
    expect(onizleme.sifirlanan).toEqual([{ name: 'Ürün 4', depo: null, adet: 13, belge: 21, geri: true }]);
    expect([magazada(3), k.bakiye(4), k.depoda(3)]).toEqual([40, 0, 30]);
    expect([k.satirlari(21, 3), k.satirlari(21, 4)]).toEqual([[-28], [-13]]);
    expect([...kutudakiGecisler()[0]!.duzeltmeler].filter((d) => d[0] === 21).sort((a, b) => a[1] - b[1])).toEqual([[21, 3, 68, -28], [21, 4, 13, -13]]);
    expect(await eksik()).toEqual([]);
  });

  it('önizlemede neden: geri gelen belge, sayımın sıfırladığı ürün ve sayımdan sonra gelen belge ayrı söylenir', async () => {
    const nedenler = async (belgeler: number[]) => (await geriGetir(belgeler)).onizleme.liste.map((x) => [x.name, x.once, x.sonra, x.neden]);
    await fis(1, 'mal_kabul', [[3, 100]]);
    await eskiBitirme();
    expect(await nedenler([1])).toEqual([['Ürün 3', 0, 100, 'belge']]);
    await say(21, [[3, 40]]);
    await fis(2, 'mal_kabul', [[4, 6], [5, 8]]);
    const don = k.kaydet();
    // Sayım 4'ü ve 5'i bulmadı; 5 sonra yeniden geldi, 3'e de mal eklendi
    await say(22, [[3, 40]], { sifirla: true });
    await fis(3, 'mal_kabul', [[3, 7], [5, 9]]);
    veritabaniniDondur(don);
    expect(await nedenler([22, 3])).toEqual([['Ürün 3', 40, 47, 'belge'], ['Ürün 4', 6, 0, 'sifirlandi'], ['Ürün 5', 8, 9, 'belge']]);
  });

  it('kasadaki sayımın hem öncesine hem sonrasına mal gelirse değişen adedin nedeni sonraki belgedir', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await eskiBitirme();
    await say(21, [[3, 40]]);
    const don = k.kaydet();
    await fis(5, 'mal_kabul', [[3, 7]]);
    veritabaniniDondur(don);
    const { onizleme } = await geriGetir([1, 5]);
    expect(onizleme.liste).toMatchObject([{ name: 'Ürün 3', once: 40, sonra: 47, neden: 'belge' }]);
    expect(k.satirlari(21, 3)).toEqual([-60]);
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
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir]).sort((a, b) => Number(a[0]) - Number(b[0]))).toEqual([...sonra].sort((a, b) => a - b).map((id) => [id, false]));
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

  it('mal yeniden yazılmışsa o malı yazan bütün eski belgeler uyarıyla gelir, türü ne olursa olsun', async () => {
    await gecmis();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true], [3, true], [11, true], [4, true]]);
  });

  it.each([
    ['mal kabul ve sayım', async () => {
      await fis(1, 'mal_kabul', [[3, 100]]);
      await say(11, [[3, 100]]);
    }, [[3, 100]]],
    ['satıştan sonra sayım, sayılmayanlar sıfırlanır', async () => {
      await k.gunAc();
      await fis(1, 'mal_kabul', [[3, 100], [4, 5]]);
      await k.satis([[3, 4]]);
      await say(11, [[3, 96]], { sifirla: true });
    }, [[3, 96]]],
    ['yalnız açılış sayımı', () => say(11, [[3, 40]]), [[3, 40]]],
    ['mal kabul ve transfer, iki mal kabulle yeniden', async () => {
      await fis(1, 'mal_kabul', [[3, 100]]);
      await fis(2, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    }, [[3, 70], [3, 30, DEPO]]],
  ] as [string, () => Promise<void>, [number, number, number?][]][])('mal kabulle yeniden yazılan mal varsayılan seçimle iki kez sayılmaz: %s', async (_ad, kur, yeniden) => {
    await kur();
    await eskiBitirme();
    let id = 31;
    for (const [no, adet, depo] of yeniden) await k.fis(id++, 'mal_kabul', [[no, adet]], depo ? { depo } : {});
    const once = [3, 4].map((x) => [magazada(x), k.depoda(x)]);
    const l = await varsayilan();
    if (l.length) await geriGetir(l);
    expect([3, 4].map((x) => [magazada(x), k.depoda(x)])).toEqual(once);
  });

  it('yeniden yazılan mal sonradan sayılmışsa eski belgeler seçili gelir, adet sayılan kalır', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 100]]);
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await say(32, [[3, 98]]);
    expect(await varsayilan()).toEqual([1, 11]);
    await geriGetir([1, 11]);
    expect(k.bakiye(3)).toBe(98);
  });

  it.each([
    ['hepsi depoya, satış alanı boş', () => fis(1, 'mal_kabul', [[3, 100]], { depo: DEPO }), 3, 100, 0, [[1, true]]],
    ['bir kısmı depoya, eskiden depo sayımı da var', async () => {
      await fis(1, 'mal_kabul', [[3, 100]], { depo: DEPO });
      await say(11, [[3, 100]], { depo: DEPO });
    }, 3, 60, 40, [[1, true], [11, true]]],
    ['başka ürün kaydına', () => fis(1, 'mal_kabul', [[4, 100]], { depo: DEPO }), 3, 100, 0, [[1, true]]],
  ] as [string, () => Promise<void>, number, number, number, [number, boolean][]][])('depoya girmiş mal satış alanına yeniden yazılıp transferle taşınmışsa satış alanının sayımı onu depoda tutmaz: %s', async (_ad, kur, no, depoya, kalan, beklenen) => {
    await kur();
    await eskiBitirme();
    await k.fis(31, 'mal_kabul', [[no, 100]]);
    await k.fis(32, 'transfer', [[no, depoya]], { hedefDepo: DEPO });
    await k.say(33, [[no, kalan]]);
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual(beklenen);
    expect([magazada(no), k.depoda(no)]).toEqual([kalan, depoya]);
  });

  it.each([
    ['mal kabulü', () => fis(1, 'mal_kabul', [[3, 100]], { depo: DEPO })],
    ['sayımı', () => say(1, [[3, 100]], { depo: DEPO })],
  ] as [string, () => Promise<void>][])('mal satış alanında sayılarak yeniden girilip depoya taşınmışsa deponun eski %s seçili gelmez', async (_ad, kur) => {
    await kur();
    await eskiBitirme();
    await k.say(31, [[3, 100]]);
    await k.fis(32, 'transfer', [[3, 100]], { hedefDepo: DEPO });
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true]]);
    expect([magazada(3), k.depoda(3)]).toEqual([0, 100]);
  });

  it('yeniden yazılan mal kabulle eski mal kabullerin hepsi ve onlarla ortak ürünlü belgeler işaretlenir', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(5, 'mal_kabul', [[4, 10]]);
    await fis(6, 'cikis', [[4, 1]]);
    await say(11, [[4, 8]], { bolum: [4] });
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    // Eski beklenti 4'ün belgelerini (#5, #6, #11) seçili getirirdi: #11 onları tutuyor. #11 onlarla birlikte gitti, kayıptan
    // sonra yapılmış sayım değildir; 4'ün malı 3'ün kaydına girilmiş olabilir
    expect(await varsayilan()).toEqual([]);
    // 4 kayıptan sonra sayılınca belgeleri sonucu değiştirmez
    await say(32, [[4, 8]], { bolum: [4] });
    expect(await varsayilan()).toEqual([5, 6, 11]);
    await geriGetir([5, 6, 11]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 8]);
  });

  it('eski sayımın yalnız bir kısmını sonraki canlı sayım kapsıyorsa eski sayım seçili gelir', async () => {
    await fis(1, 'mal_kabul', [[3, 20], [4, 10]]);
    await say(11, [[3, 20], [4, 8]]);
    await eskiBitirme();
    await say(21, [[3, 15]], { bolum: [3] });
    expect(await varsayilan()).toEqual([1, 11]);
    await geriGetir([1, 11]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([15, 8]);
  });

  /** Kasada mal varken kaybolan belgenin düşürdüğü adet, kayıptan sonra çıkış ya da transferle yazılmış */
  describe('kaybolan belgenin düşürdüğü adet yeniden düşülmüşse belge seçili gelmez, adet raftaki kalır', () => {
    const DUSEN: [string, () => Promise<void>, () => Promise<void>, [number, number]][] = [
      ['sayım, fazlası depoya taşınmış', () => say(11, [[3, 70]]), () => fis(31, 'transfer', [[3, 30]], { hedefDepo: DEPO }), [70, 30]],
      ['sayım, fazlası çıkışla', () => say(11, [[3, 90]]), () => fis(31, 'cikis', [[3, 10]]), [90, 0]],
      ['depo transferi, çıkışla', () => fis(11, 'transfer', [[3, 30]], { hedefDepo: DEPO }), () => fis(31, 'cikis', [[3, 30]]), [70, 0]],
      ['depo transferi, çıkış ve depo sayımıyla', () => fis(11, 'transfer', [[3, 30]], { hedefDepo: DEPO }), async () => {
        await fis(31, 'cikis', [[3, 30]]);
        await say(32, [[3, 30]], { depo: DEPO });
      }, [70, 30]],
      ['stok çıkışı, transferle', () => fis(11, 'cikis', [[3, 30]]), () => fis(31, 'transfer', [[3, 30]], { hedefDepo: DEPO }), [70, 30]],
    ];
    it.each(DUSEN)('%s', async (_ad, kaybolan, duzeltme, raf) => {
      await fis(1, 'mal_kabul', [[3, 100], [5, 4]]);
      const don = k.kaydet();
      await kaybolan();
      veritabaniniDondur(don);
      await duzeltme();
      expect([magazada(3), k.depoda(3)]).toEqual(raf);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[11, true]]);
    });

    it.each(DUSEN)('kaybolan kasaya dönmüş, düzeltmesi eksikse düzeltme seçili gelmez: %s', async (_ad, kaybolan, duzeltme, raf) => {
      await fis(1, 'mal_kabul', [[3, 100], [5, 4]]);
      const don = k.kaydet();
      await kaybolan();
      const ileri = k.kaydet();
      veritabaniniDondur(don);
      await duzeltme();
      expect([magazada(3), k.depoda(3)]).toEqual(raf);
      veritabaniniDondur(ileri);
      expect(await varsayilan()).not.toContain(31);
    });

    it.each([
      ['sayımda bulunmayan ürün', () => say(11, [[3, 100]], { sifirla: true })],
      ['0 sayılan ürün', () => say(11, [[4, 0]], { bolum: [4] })],
    ] as [string, () => Promise<void>][])('%s', async (_ad, kaybolan) => {
      await fis(1, 'mal_kabul', [[3, 100], [4, 7]]);
      const don = k.kaydet();
      await kaybolan();
      expect(k.bakiye(4)).toBe(0);
      veritabaniniDondur(don);
      await fis(31, 'cikis', [[4, 7]]);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[11, true]]);
    });

    it('sayım 0 fark yazmış, düşen adet onunla birlikte kaybolan satışmış', async () => {
      await k.gunAc();
      await fis(1, 'mal_kabul', [[3, 100], [4, 5]]);
      const don = k.kaydet();
      await k.satis([[3, 4], [4, 5]]);
      await say(11, [[3, 96]], { sifirla: true });
      expect(k.satirlari(11, 3)).toEqual([0]);
      veritabaniniDondur(don);
      await fis(31, 'cikis', [[4, 5]]);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[11, true]]);
      await fis(32, 'cikis', [[3, 4]]);
      expect(await varsayilan()).toEqual([]);
    });

    it('eksi adedi 0’a çıkaran sayım, mal kabulle yazılmış', async () => {
      await fis(1, 'cikis', [[3, 3]]);
      const don = k.kaydet();
      await say(11, [[3, 0]], { bolum: [3] });
      veritabaniniDondur(don);
      await fis(31, 'mal_kabul', [[3, 3]]);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[11, true]]);
    });

    it('düzeltme birlikte kaybolan belgelerin hepsinin farkıdır: önceki mal kabul de seçili gelmez', async () => {
      await fis(1, 'mal_kabul', [[3, 100], [4, 5]]);
      const don = k.kaydet();
      await fis(10, 'mal_kabul', [[3, 20]]);
      await say(11, [[3, 70]]);
      await fis(12, 'mal_kabul', [[4, 5]]);
      veritabaniniDondur(don);
      await fis(31, 'cikis', [[3, 30]]);
      expect(await varsayilan()).toEqual([12]);
      await geriGetir([12]);
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([70, 10]);
    });

    it('sayımın yazmadığı ürünün çıkışı belgeyi işaretlemez; yazdığının çıkışı işaretler, o yerde sonradan yapılan sayım bütün ürünlerini tutunca kaldırır', async () => {
      await fis(1, 'mal_kabul', [[3, 100], [4, 5], [5, 2]]);
      const don = k.kaydet();
      await say(11, [[3, 70], [4, 5]]);
      veritabaniniDondur(don);
      await fis(30, 'cikis', [[5, 1]]);
      expect(await varsayilan()).toEqual([11]);
      // Eski beklenti seçiliydi: sayım 4'ün adedini düşürmemişti. Artık yönüne bakılmaz, malına dokunulmuş olması yeter
      await fis(31, 'cikis', [[4, 1]]);
      expect(await varsayilan()).toEqual([]);
      await fis(32, 'cikis', [[3, 30]]);
      await say(33, [[3, 69]]);
      expect(await varsayilan()).toEqual([]);
      await say(34, [[4, 4]]);
      expect(await varsayilan()).toEqual([11]);
      await geriGetir([11]);
      expect([k.bakiye(3), k.bakiye(4), k.bakiye(5)]).toEqual([69, 4, 1]);
    });
  });

  it('çıkış ve transfer yeniden yazılmışsa aynı ürünün mal kabulü de uyarıyla gelir', async () => {
    await fis(1, 'mal_kabul', [[3, 100], [4, 10]]);
    await fis(2, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    await fis(3, 'cikis', [[4, 2]]);
    await eskiBitirme();
    await fis(32, 'transfer', [[3, 30]], { hedefDepo: DEPO });
    await fis(33, 'cikis', [[4, 2]]);
    // Eski beklenti mal kabulü seçili getirirdi. O yokken malına iki belge dokundu; malın yalnız çıkışla mı düzeltildiğini
    // kasa bilemez, mal kabulü patron seçer
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true], [3, true]]);
    await geriGetir([1]);
    expect([magazada(3), k.depoda(3), k.bakiye(4)]).toEqual([70, 30, 8]);
  });

  /** Boşalmış stoğa mal yeniden yazıldı (#31), sonra veritabanı ondan önceki yedeğe döndü: ikisi de kasada yok */
  async function yenidenYazildi() {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(2, 'cikis', [[3, 1]]);
    await eskiBitirme();
    const don = k.kaydet();
    await fis(31, 'mal_kabul', [[3, 100]]);
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
  }

  it('yeniden yazılan mal da kasada yoksa ikisi de uyarıyla gelir: malı hangi belgenin yazacağını patron seçer', async () => {
    await yenidenYazildi();
    // Eski beklenti yenisini (#31) seçili getirirdi. İşaretli belgeyle ortak ürünü var: hiçbiri kendiliğinden seçilmez
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true], [31, true]]);
    await geriGetir([31]);
    expect(k.bakiye(3)).toBe(100);
  });

  it('yeniden yazılan mal geri getirildikten sonra eski belge uyarısını korur', async () => {
    await yenidenYazildi();
    await geriGetir([31]);
    k.ilerle();
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true]]);
  });

  it('kasada olmayan ürün ve depo belgenin bütününü bekletir; ürün gelince belge seçilebilir', async () => {
    await gecmis();
    await eskiBitirme();
    const P = k.schema.products;
    k.db.update(P).set({ extId: 'r999' }).where(eq(P.id, k.u[5]!)).run();
    // Kasanın bildiği depolar listeyle birlikte yenilenir: bu depo panelin listesinde de yok
    k.panel.arsiv[1]!.hedefDepo = 77;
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

  it('okunamayan sayımın türü yine söylenir: önceki malın sayımla düzelmeyeceği uyarılabilir', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 90]]);
    await eskiBitirme();
    k.panel.arsiv[1] = { ...k.panel.arsiv[1]!, kapsam: 'yeni_kapsam' };
    expect((await eksik()).map((b) => [b.belge, b.tur, b.durum, b.satir])).toEqual([[1, 'mal_kabul', 'hazir', 1], [11, 'sayim', 'okunamadi', 0]]);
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
    // Yeniden girilen mal yok: hiçbir belge uyarılmaz
    expect((await eksik()).filter((b) => b.tekrarOlabilir)).toEqual([]);
    await geriGelir(r, tam);
  });

  it.each([31, 32, 33, 34, 35, 36, 37, 38, 39, 40])('boşalmış stoğa rafta olan yeniden yazılmışsa varsayılan seçim hiçbir yerin adedini aşırmaz, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 8; id++) await belgeEkle(r, id);
    const raf = [3, 4, 5].map((x) => [magazada(x), k.depoda(x)] as const);
    await eskiBitirme();
    const girilen = (yer: 0 | 1) => [3, 4, 5].flatMap((x, i): [number, number][] => (raf[i]![yer] > 0 ? [[x, raf[i]![yer]]] : []));
    const sayarak = r() < 0.4;
    let id = 31;
    for (const [yer, depo] of [[0, undefined], [1, DEPO]] as const) {
      const l = girilen(yer);
      if (!l.length) continue;
      if (sayarak) await say(id++, l, { ...(depo ? { depo } : {}) });
      else await k.fis(id++, 'mal_kabul', l, depo ? { depo } : {});
    }
    const l = await varsayilan();
    if (l.length) await geriGetir(l);
    [3, 4, 5].forEach((x, i) => {
      expect(magazada(x), `Ürün ${x}`).toBeLessThanOrEqual(Math.max(0, raf[i]![0]));
      expect(k.depoda(x), `Ürün ${x}, depo`).toBeLessThanOrEqual(Math.max(0, raf[i]![1]));
    });
  });

  it.each([41, 42, 43, 44, 45, 46, 47, 48, 49, 50])('rafta olan satış alanına yeniden yazılıp depoya transferle taşınmış ve satış alanı sayılmışsa da aşırmaz, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 6; id++) await belgeEkle(r, id);
    // Geçmişte depoya doğrudan girmiş mal her zaman olsun
    await fis(7, 'mal_kabul', [[3 + (tohum % 3), 5 + (tohum % 7)]], { depo: DEPO });
    const raf = [3, 4, 5].map((x) => [Math.max(0, magazada(x)), Math.max(0, k.depoda(x))] as const);
    await eskiBitirme();
    if (r() < 0.5) rmSync(gunluk(), { force: true });
    const satirlar = (adet: (i: number) => number) => [3, 4, 5].flatMap((x, i): [number, number][] => (adet(i) > 0 ? [[x, adet(i)]] : []));
    // Mal kabulle ya da satış alanının sayımıyla
    const hepsi = satirlar((i) => raf[i]![0] + raf[i]![1]);
    if (r() < 0.5) await k.fis(31, 'mal_kabul', hepsi);
    else await k.say(31, hepsi);
    await k.fis(32, 'transfer', satirlar((i) => raf[i]![1]), { hedefDepo: DEPO });
    if (r() < 0.7) await k.say(33, [3, 4, 5].map((x, i): [number, number] => [x, raf[i]![0]]));
    const l = await varsayilan();
    if (l.length) await geriGetir(l);
    [3, 4, 5].forEach((x, i) => {
      expect(magazada(x), `Ürün ${x}`).toBeLessThanOrEqual(raf[i]![0]);
      expect(k.depoda(x), `Ürün ${x}, depo`).toBeLessThanOrEqual(raf[i]![1]);
    });
  });

  it.each([51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66])('rafta olana mal kabul, çıkış, transfer ya da sayımla düzeltilmiş kasada varsayılan seçim düzeltilen adedi değiştirmez, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    const n = (en: number) => Math.floor(r() * en);
    const URUN = [3, 4, 5];
    await fis(1, 'mal_kabul', URUN.map((x) => [x, 40 + n(20)]));
    await fis(2, 'mal_kabul', URUN.map((x) => [x, 40 + n(20)]), { depo: DEPO });
    const don = k.kaydet();
    const bosalan = r() < 0.3;
    for (let id = 3; id <= 4 + n(4); id++) await belgeEkle(r, id);
    const raf = URUN.map((x) => [Math.max(0, magazada(x)), Math.max(0, k.depoda(x))] as [number, number]);
    if (bosalan) await eskiBitirme();
    else veritabaniniDondur(don);
    if (r() < 0.3) rmSync(gunluk(), { force: true });
    const adet = (x: number, yer: number) => (yer ? k.depoda(x) : magazada(x));
    let id = 31;
    const duzelen = URUN.filter(() => r() < 0.8);
    const fark = (yer: number) => duzelen.map((x) => [x, raf[x - 3]![yer]! - adet(x, yer)] as [number, number]);
    if (r() < 0.6) {
      const giden = fark(0).flatMap(([x, d]): [number, number][] => (d < 0 && raf[x - 3]![1] > k.depoda(x) ? [[x, Math.min(-d, raf[x - 3]![1] - k.depoda(x))]] : []));
      if (giden.length) await k.fis(id++, 'transfer', giden, { hedefDepo: DEPO });
    }
    for (const yer of karistir(r, [0, 1])) {
      const depo = yer ? { depo: DEPO } : {};
      const l = fark(yer);
      if (r() < 0.25) {
        if (l.length) await k.say(id++, l.map(([x]) => [x, raf[x - 3]![yer]!]), { ...depo, ...(r() < 0.5 ? { bolum: duzelen } : {}) });
        continue;
      }
      const eksigi = l.filter(([, d]) => d > 0);
      const fazlasi = l.flatMap(([x, d]): [number, number][] => (d < 0 ? [[x, -d]] : []));
      if (eksigi.length) await k.fis(id++, 'mal_kabul', eksigi, depo);
      if (fazlasi.length) await k.fis(id++, 'cikis', fazlasi, depo);
    }
    const once = duzelen.map((x) => [magazada(x), k.depoda(x)]);
    expect(once).toEqual(duzelen.map((x) => raf[x - 3]));
    const l = await varsayilan();
    if (l.length) await geriGetir(l);
    expect(duzelen.map((x) => [magazada(x), k.depoda(x)]), `düzelen ${duzelen}, seçilen ${l}`).toEqual(once);
  });

  /**
   * Birden çok kayıp. `raf` malın gerçekte durduğu yerdir: her gerçek belge onu da değiştirir. Kayıptan (yedeğe dönüş ya da
   * boşaltan bitirme) sonra kasadaki adet, ürünlerin bir kısmında ya da hiçbirinde rafa göre düzeltilir: transfer, mal kabul,
   * çıkış ve sayımla, karışık sırayla; bazen de kasada bir süre bekleyen mal kabulle. Arada varsayılan ya da elle seçimle geri
   * getirilir, her birinden önce yedek alınır: sonraki kayıp ona da döner. Varsayılan seçimden sonra: düzeltilmiş ürünün adedi
   * değişmez; düzeltilmemiş ürünün eksik belgesi ya uyarılıdır ya da adedi raftakidir. Elle seçimin bozduğu ürüne (`bozuk`,
   * veritabanıyla birlikte geri döner) bakılmaz
   */
  it.each(Array.from({ length: 40 }, (_, i) => 296 + i))('birkaç kez kaybolan ve rafa göre düzeltilen kasada varsayılan seçim sessizce yanlış adet yazmaz, tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    const n = (en: number) => Math.floor(r() * en);
    const URUN = [3, 4, 5];
    const YER = [undefined, DEPO] as const;
    const raf = new Map(URUN.map((x) => [x, [0, 0] as [number, number]]));
    const kasada = (x: number) => [magazada(x), k.depoda(x)];
    const yeri = (yer: number) => (yer ? { depo: DEPO } : {});
    const bazisi = () => {
      const l = URUN.filter(() => r() < 0.6);
      return l.length ? l : [URUN[n(3)]!];
    };
    let id = 0;
    /** Kaybolan malı yeniden yazılmış ürünler */
    const yazilan = new Set<number>();
    let bozuk = new Set<number>();
    const yedekler: (() => void)[] = [];
    /** Elle seçimden hemen önceki yedek: yanlış seçen patron çoğu kez ona döner */
    let secimOncesi = null as (() => void) | null;
    const yedekle = () => {
      const [don, b] = [k.kaydet(), new Set(bozuk)];
      const yedek = () => {
        don();
        bozuk = new Set(b);
      };
      yedekler.push(yedek);
      return yedek;
    };
    async function gercekBelge() {
      const yer = n(2);
      const l = bazisi();
      const olan = l.filter((x) => raf.get(x)![yer]! > 0);
      const tur = n(5);
      if (tur < 2 || (tur < 4 && !olan.length)) {
        const satirlar = l.map((x): [number, number] => [x, 1 + n(30)]);
        for (const [x, a] of satirlar) raf.get(x)![yer]! += a;
        return fis(++id, 'mal_kabul', satirlar, yeri(yer));
      }
      if (tur < 4) {
        const satirlar = olan.map((x): [number, number] => [x, 1 + n(raf.get(x)![yer]!)]);
        for (const [x, a] of satirlar) raf.get(x)![yer]! -= a;
        if (tur === 2) return fis(++id, 'cikis', satirlar, yeri(yer));
        for (const [x, a] of satirlar) raf.get(x)![1 - yer]! += a;
        return fis(++id, 'transfer', satirlar, { ...yeri(yer), ...(yer ? {} : { hedefDepo: YER[1] }) });
      }
      // Sayılan rafta bulunandır; tam sayımda bulunmayan ürün rafta da yoktur
      const hepsi = r() < 0.5;
      const satirlar = l.map((x): [number, number] => [x, Math.max(0, raf.get(x)![yer]! - (r() < 0.3 ? n(4) : 0))]);
      for (const [x, a] of satirlar) raf.get(x)![yer]! = a;
      if (hepsi) for (const x of URUN) if (!l.includes(x)) raf.get(x)![yer]! = 0;
      return say(++id, satirlar, { ...yeri(yer), sifirla: hepsi, ...(!hepsi && r() < 0.5 ? { bolum: l } : {}) });
    }
    async function duzelt(urunler: number[]) {
      for (let tur = 0; tur < 2; tur++) {
        const fark = (yer: number) => urunler.map((x) => [x, raf.get(x)![yer]! - kasada(x)[yer]!] as const);
        const giden = r() < 0.6 ? fark(0).flatMap(([x, d]): [number, number][] => (d < 0 && raf.get(x)![1]! > k.depoda(x) ? [[x, Math.min(-d, raf.get(x)![1]! - k.depoda(x))]] : [])) : [];
        if (giden.length) await fis(++id, 'transfer', giden, { hedefDepo: DEPO });
        const donen = r() < 0.6 ? fark(1).flatMap(([x, d]): [number, number][] => (d < 0 && raf.get(x)![0]! > magazada(x) ? [[x, Math.min(-d, raf.get(x)![0]! - magazada(x))]] : [])) : [];
        if (donen.length) await fis(++id, 'transfer', donen, { depo: DEPO });
        for (const yer of karistir(r, [0, 1])) {
          const l = fark(yer).filter(([, d]) => d !== 0);
          if (!l.length) continue;
          if (r() < 0.3) await say(++id, l.map(([x]) => [x, raf.get(x)![yer]!]), { ...yeri(yer), ...(r() < 0.5 ? { bolum: l.map(([x]) => x) } : {}) });
          else {
            const eksigi = l.flatMap(([x, d]): [number, number][] => (d > 0 ? [[x, d]] : []));
            const fazlasi = l.flatMap(([x, d]): [number, number][] => (d < 0 ? [[x, -d]] : []));
            if (eksigi.length) await fis(++id, 'mal_kabul', eksigi, yeri(yer));
            if (fazlasi.length) await fis(++id, 'cikis', fazlasi, yeri(yer));
          }
        }
      }
      for (const x of urunler) {
        expect(kasada(x), `Ürün ${x} düzeltildi`).toEqual(raf.get(x));
        yazilan.add(x);
        bozuk.delete(x);
      }
    }
    async function elleGetir() {
      const hepsi = r() < 0.5;
      const secilen = (await eksik()).filter((b) => b.durum === 'hazir' && (hepsi || r() < 0.5)).map((b) => b.belge);
      if (!secilen.length) return;
      secimOncesi = yedekle();
      await geriGetir(secilen);
      for (const x of yazilan) if (JSON.stringify(kasada(x)) !== JSON.stringify(raf.get(x))) bozuk.add(x);
    }
    /** Kaybolan malın bir yerdeki eksiği, bu kasada henüz olmayan bir ürünle aynı belgeye yazılır; ürün sonra gelir */
    async function bekleyerekDuzelt() {
      const yer = n(2);
      const satirlar = URUN.flatMap((x): [number, number][] => (raf.get(x)![yer]! > kasada(x)[yer]! ? [[x, raf.get(x)![yer]! - kasada(x)[yer]!]] : []));
      if (!satirlar.length) return;
      const urun6 = (extId: string) => k.db.update(k.schema.products).set({ extId }).where(eq(k.schema.products.id, k.u[6]!)).run();
      urun6('r999');
      const b = { id: ++id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: iso(k.ilerle()), onaylayan: 'Onaylayan', ...yeri(yer), satirlar: [...satirlar, [6, 1]].map(([x, a]) => [x, null, null, a]) };
      await k.liste(b);
      for (const [x] of satirlar) yazilan.add(x);
      expect(await varsayilan(), `#${b.id} bekliyor`).toEqual([]);
      if (r() < 0.5) await elleGetir();
      k.ilerle();
      urun6('r6');
      await k.liste(b);
      k.panel.arsiv.push({ ...b, durum: 'uygulandi', egitim: k.ayar.trainingMode(), uygulandi: iso(k.uygulanan(b.id)!.appliedAt), uygulanmayan: [] });
      for (const [x] of satirlar) if (kasada(x)[yer] !== raf.get(x)![yer]) bozuk.add(x);
    }
    async function varsayilaniGetir() {
      const l = await eksik();
      const once = new Map(URUN.map((x) => [x, kasada(x)]));
      const secilen = l.filter((b) => b.durum === 'hazir' && !b.tekrarOlabilir).map((b) => b.belge);
      const arsivde = (b: number) => k.panel.arsiv.find((a) => a.id === b)!;
      const yazar = (b: number, x: number) => {
        const a = arsivde(b);
        return a.sayilmayanlar === 'sifirla' || (a.satirlar as unknown[][]).some((s) => s[0] === x);
      };
      if (secilen.length) {
        yedekle();
        await geriGetir(secilen);
      }
      for (const x of URUN) {
        if (bozuk.has(x)) continue;
        const ne = `Ürün ${x}, seçilen ${secilen}, uyarılı ${l.filter((b) => b.tekrarOlabilir).map((b) => b.belge)}`;
        if (JSON.stringify(once.get(x)) === JSON.stringify(raf.get(x))) expect(kasada(x), ne).toEqual(raf.get(x));
        else if (!l.some((b) => b.tekrarOlabilir && yazar(b.belge, x))) expect(kasada(x), ne).toEqual(raf.get(x));
      }
    }

    yedekle();
    for (let i = 0; i < 1 + n(3); i++) await gercekBelge();
    for (let kayip = 0, kac = 1 + n(4); kayip < kac; kayip++) {
      yedekle();
      const geriAlir = !!secimOncesi && r() < 0.6;
      for (let i = geriAlir && r() < 0.6 ? 9 : 0; i < 1 + n(4); i++) {
        await gercekBelge();
        if (r() < 0.3) yedekle();
      }
      if (!geriAlir && k.ayar.getSettings().liveSince == null && r() < 0.3) await eskiBitirme();
      else {
        veritabaniniDondur(geriAlir ? secimOncesi! : yedekler[n(yedekler.length)]!);
        denetim('yedek', { appliedAt: k.simdi() });
        (await import('../server/services/stok-belge-gunlugu')).belgeGunlugunuEsitle();
      }
      if (r() < 0.2) rmSync(gunluk(), { force: true });
      const nasil = geriAlir && r() < 0.6 ? 1 : r();
      if (nasil < 0.2) await bekleyerekDuzelt();
      else if (nasil < 0.7) await duzelt(r() < 0.4 ? URUN : URUN.filter(() => r() < 0.6));
      const ne = r();
      if (ne < 0.3) await varsayilaniGetir();
      else if (ne < 0.7) {
        await elleGetir();
        if (r() < 0.4) await duzelt(URUN);
      }
    }
    await varsayilaniGetir();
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

  const gunlugunuSil = () => rmSync(gunluk(), { force: true });
  const oldugu = () => {};

  it.each([['belge günlüğüyle', oldugu], ['belge günlüğü yokken', gunlugunuSil]])('denemenin bitişinden önceki yedeğe dönülmüş: yeniden yazılan mal, eskisi kasada dururken seçili gelmez (%s)', async (_ad, gunlugu) => {
    await fis(1, 'mal_kabul', [[3, 100], [4, 6]]);
    const don = k.kaydet();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await fis(32, 'mal_kabul', [[5, 7]]);
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    gunlugu();
    // Eski beklenti #32'yi seçili getirirdi. İki mal kabul ürünü başka olsa da çakışır, eskisi kasada dururken de: 5'in malı
    // kasadaki #1'in malı olabilir
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[31, true], [32, true]]);
    await geriGetir([32]);
    expect([k.bakiye(3), k.bakiye(4), k.bakiye(5)]).toEqual([100, 6, 7]);
  });

  it.each([['belge günlüğüyle', oldugu], ['belge günlüğü yokken', gunlugunuSil]])('denemenin bitişinden önceki yedeğe dönülmüş: malı kasadaki depoya bir daha taşıyan belgeler seçili gelmez (%s)', async (_ad, gunlugu) => {
    await fis(1, 'mal_kabul', [[3, 100]], { depo: DEPO });
    const don = k.kaydet();
    await eskiBitirme();
    await fis(31, 'mal_kabul', [[3, 100]]);
    await fis(32, 'transfer', [[3, 100]], { hedefDepo: DEPO });
    const sayimsiz = k.kaydet();
    const arsiv = [...k.panel.arsiv];
    await say(33, [[3, 0]]);
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    gunlugu();
    // Satış alanının sayımı da kasada yok
    expect(await varsayilan()).not.toContain(31);
    expect(await varsayilan()).not.toContain(32);
    if ((await varsayilan()).length) await geriGetir(await varsayilan());
    expect([magazada(3), k.depoda(3)]).toEqual([0, 100]);

    // Satış alanı geri yüklemeden sonra sayılmış
    sayimsiz();
    k.panel.arsiv = arsiv;
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    gunlugu();
    await k.say(34, [[3, 0]]);
    expect(await varsayilan()).toEqual([]);
    expect([magazada(3), k.depoda(3)]).toEqual([0, 100]);
  });

  it.each([['belge günlüğüyle', oldugu], ['belge günlüğü yokken', gunlugunuSil]])('aynı yedeğe iki kez dönülmüş: arada yeniden yazılan mal bir kez gelir (%s)', async (_ad, gunlugu) => {
    const don = k.kaydet();
    const yukle = () => {
      veritabaniniDondur(don);
      denetim('yedek', { appliedAt: k.simdi() });
    };
    await fis(1, 'mal_kabul', [[3, 100]]);
    await say(11, [[3, 100]]);
    yukle();
    await fis(31, 'mal_kabul', [[3, 100]]);
    yukle();
    gunlugu();
    // Eski beklenti #31'i seçili getirirdi: işaretli #1 ile ortak ürünü var, o da işaretlenir
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [11, true], [31, true]]);
    await geriGetir([31]);
    expect(k.bakiye(3)).toBe(100);
  });

  it.each([['belge günlüğüyle', oldugu], ['belge günlüğü yokken', gunlugunuSil]])('işaretlenen mal kabulün ürününü yazan çıkış da seçili gelmez, stok eksiye düşmez (%s)', async (_ad, gunlugu) => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(2, 'cikis', [[3, 30]]);
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    gunlugu();
    await fis(31, 'mal_kabul', [[4, 5]]);
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true]]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([0, 5]);
  });

  it('arada geri yükleme olmuş eski belgelerin birlikte durup durmadığı bilinmiyorsa çıkış yine mal kabulüyle birlikte uyarılır', async () => {
    await fis(1, 'mal_kabul', [[3, 100]]);
    denetim('yedek', { appliedAt: k.simdi() });
    await fis(2, 'cikis', [[3, 30]]);
    await eskiBitirme();
    gunlugunuSil();
    await fis(31, 'mal_kabul', [[4, 5]]);
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [2, true]]);
  });

  it.each([['belge günlüğüyle', oldugu], ['belge günlüğü yokken', gunlugunuSil]])('eski belgelerle birlikte gitmiş sayım, malı kayıptan sonra saymış sayılmaz (%s)', async (_ad, gunlugu) => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[4, 100]]);
    await say(11, [[3, 0]], { bolum: [3] });
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    gunlugu();
    // Aynı mal başka ürün kaydına yeniden girilmiş. Eski beklenti #11'i seçili getirirdi: o yokken saydığı ürüne mal girildi
    await fis(31, 'mal_kabul', [[3, 100]]);
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [11, true]]);
  });

  describe('eskisi kasaya dönmüş, yenisi eksik', () => {
    /** #1 uygulanır; veritabanı ondan önceye, sonra #1'li yedeğe döner. `arada`: ondan önceki veritabanında olan */
    async function ikiYukleme(arada: () => Promise<unknown>) {
      const bos = k.kaydet();
      const yukle = (don: () => void) => {
        veritabaniniDondur(don);
        denetim('yedek', { appliedAt: k.simdi() });
      };
      await fis(1, 'mal_kabul', [[3, 20], [4, 5]]);
      const b = k.kaydet();
      yukle(bos);
      await arada();
      yukle(b);
    }

    it.each([
      ['belge günlüğüyle', oldugu, oldugu],
      ['belge günlüğü yokken', oldugu, gunlugunuSil],
      ['belge günlüğü yenisinden sonra başlamış', async () => {
        gunlugunuSil();
        (await import('../server/services/stok-belge-gunlugu')).belgeGunlugunuEsitle();
        expect(JSON.parse(readFileSync(gunluk(), 'utf8'))).toMatchObject({ donemler: [{ belgeler: [2], sonra: [] }] });
      }, oldugu],
    ])('aynı mal arada yeniden girilmişse yenisi uyarıyla gelir (%s)', async (_ad, arada, sonra) => {
      await ikiYukleme(async () => {
        await fis(2, 'mal_kabul', [[3, 20]]);
        await arada();
      });
      sonra();
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[2, true]]);
      expect(k.bakiye(3)).toBe(20);
    });

    it('arada yapılan sayım ürünü tutuyorsa sonucu eskisine bağlı değildir: ikisi de seçili gelir', async () => {
      await ikiYukleme(async () => {
        await say(2, [[3, 18], [4, 5]]);
        await fis(3, 'cikis', [[3, 1]]);
      });
      expect(await varsayilan()).toEqual([2, 3]);
      await geriGetir([2, 3]);
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([17, 5]);
    });
  });

  it('neden gittiği kayıtlı olmayan belge uyarıyla gelir', async () => {
    await fis(1, 'mal_kabul', [[3, 20]]);
    const don = k.kaydet();
    await fis(2, 'cikis', [[3, 5]]);
    veritabaniniDondur(don);
    gunlugunuSil();
    expect(await varsayilan()).toEqual([]);
    denetim('yedek', { appliedAt: k.simdi() });
    expect(await varsayilan()).toEqual([]);
  });

  it('biri öbürü yokken uygulanmış belgeler sonra birlikte durmuş olsa da sonraki geri yüklemede uyarıyla gelir', async () => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 100]]);
    await fis(2, 'mal_kabul', [[3, 20]]);
    veritabaniniDondur(don);
    await fis(5, 'mal_kabul', [[3, 7]]);
    expect(await varsayilan()).toEqual([]);
    await geriGetir([1, 2]);
    veritabaniniDondur(don);
    denetim('yedek', { appliedAt: k.simdi() });
    // Eski beklenti üçünü seçili getirirdi: birlikte durmuşlardı. Birlikte durmaları patronun o günkü seçimidir, #5'in ayrı mal
    // olduğunu söylemez: seçim yanlış olup yedekle geri alınmış da olabilir. #5, #1 ve #2 yokken uygulandı
    expect(await varsayilan()).toEqual([]);
    await geriGetir([1, 2, 5]);
    expect(k.bakiye(3)).toBe(127);
    await fis(6, 'cikis', [[4, 1]]);
    expect(JSON.parse(readFileSync(gunluk(), 'utf8'))).toMatchObject({ donemler: [{ belgeler: [1], sonra: [2] }, { belgeler: [], sonra: [5] }, { belgeler: [1, 2, 5], sonra: [] }, { belgeler: [], sonra: [] }, { belgeler: [1, 2, 5], sonra: [6] }] });
  });

  describe('elle geri getirme yedekle geri alınmış', () => {
    const KAYIP: [string, () => Promise<void>, () => Promise<void>, [number, number]][] = [
      ['mal kabul', () => fis(2, 'mal_kabul', [[3, 10]]), () => fis(31, 'mal_kabul', [[3, 10]]), [30, 40]],
      ['stok çıkışı', () => fis(2, 'cikis', [[3, 4]]), () => fis(31, 'cikis', [[3, 4]]), [16, 12]],
    ];
    /** #2 kaybolur, #31 olarak yeniden yazılır; patron #2'yi yine de seçer, sonra yaptığını yedekle geri alır */
    async function geriAl([, kaybolan, yenisi, [raf, iki]]: (typeof KAYIP)[number], arada = () => {}) {
      await fis(1, 'mal_kabul', [[3, 20]]);
      const ilk = k.kaydet();
      await kaybolan();
      veritabaniniDondur(ilk);
      await yenisi();
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[2, true]]);
      const once = k.kaydet();
      arada();
      await geriGetir([2]);
      expect(k.bakiye(3)).toBe(iki);
      return { ilk, once, raf };
    }

    it.each(KAYIP)('eski belge yine uyarıyla gelir: %s', async (...x) => {
      const { once, raf } = await geriAl(x);
      veritabaniniDondur(once);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[2, true]]);
      expect(k.bakiye(3)).toBe(raf);
    });

    it.each(KAYIP)('belge günlüğü geri getirirken başlamışsa da: %s', async (...x) => {
      const { once, raf } = await geriAl(x, gunlugunuSil);
      veritabaniniDondur(once);
      denetim('yedek', { appliedAt: k.simdi() });
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[2, true]]);
      expect(k.bakiye(3)).toBe(raf);
    });

    it.each(KAYIP)('ikisinin de olmadığı yedeğe dönülmüşse ikisi de uyarıyla gelir: %s', async (...x) => {
      const { ilk } = await geriAl(x);
      veritabaniniDondur(ilk);
      expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[2, true], [31, true]]);
    });

    it('günlük geri getirmeden sonra silinmişse kasada birlikte duran belgelerin birlikte uygulandığı varsayılmaz', async () => {
      const { ilk } = await geriAl(KAYIP[0]!);
      gunlugunuSil();
      (await import('../server/services/stok-belge-gunlugu')).belgeGunlugunuEsitle();
      veritabaniniDondur(ilk);
      expect(await varsayilan()).toEqual([]);
    });

    it('günlük silindikten sonra ikisini de taşıyan yedek yüklenmişse gelen belgeler o sırada uygulanmış sayılmaz', async () => {
      const { ilk } = await geriAl(KAYIP[0]!);
      const ikisi = k.kaydet();
      const { belgeGunlugunuEsitle } = await import('../server/services/stok-belge-gunlugu');
      veritabaniniDondur(ilk);
      gunlugunuSil();
      belgeGunlugunuEsitle();
      veritabaniniDondur(ikisi);
      belgeGunlugunuEsitle();
      veritabaniniDondur(ilk);
      expect(await varsayilan()).toEqual([]);
    });
  });

  it('günlükten önce geri yüklenmiş ve stoğu boşaltan bitirmeyle kaydı silinmiş kasada yeniden yazılan mal ve eskisi uyarıyla gelir', async () => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 10]]);
    veritabaniniDondur(don);
    writeFileSync(sonYukleme(), JSON.stringify({ at: k.simdi(), pathname: 'ornek.db', copy: 'onceki.db', done: true }));
    await fis(31, 'mal_kabul', [[3, 10]]);
    k.db.delete(k.schema.auditLog).run();
    await eskiBitirme();
    gunlugunuSil();
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true], [31, true]]);
    // Yapılamamış yükleme kayıp değildir: belgeleri yalnız bitirme götürmüş sayılır
    writeFileSync(sonYukleme(), JSON.stringify({ at: k.simdi(), pathname: 'ornek.db', hata: 'Örnek', done: true }));
    expect(await varsayilan()).toEqual([1, 31]);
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
      await geriGetir(await varsayilan());
      expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 5]);
      expect(sessiz).toHaveBeenCalled();
    } finally {
      sessiz.mockRestore();
      rmSync(gunluk(), { recursive: true });
      rmSync(`${gunluk()}.part`, { force: true });
    }
  });

  /** Kasanın saati `ms` ileriymiş gibi: defterde duran belge ve hareketler o kadar ileri tarihli, paneldeki anlar doğru */
  const saatIleriydi = (ms: number) =>
    k.tx((t) => {
      t.run(sql`update stock_docs_applied set applied_at = applied_at + ${ms}`);
      t.run(sql`update stock_moves set at = at + ${ms}, effective_at = effective_at + ${ms}`);
    });
  /** Belgelerin defterdeki sırası */
  const siradakiler = () => [...k.db.select().from(k.schema.stockDocsApplied).all()].sort((a, b) => a.sira! - b.sira! || a.appliedAt - b.appliedAt || a.panelDocId - b.panelDocId).map((b) => b.panelDocId);

  it.each([[[[3, 4, 5]]], [[[4], [3, 5]]], [[[5], [3], [4]]]])('kasanın saati sonradan düzelmişse de belgeler kendilerinden sonraki canlı sayımın önünde kalır (%j)', async (seferler) => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30]]);
    await fis(5, 'mal_kabul', [[3, 40]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000);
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

  it.each([21, 22, 23, 24, 25, 26])('saat düzelmişken rastgele geçmiş panelin sırasıyla gelir, sonraki sayımın bulduğu adet değişmez; tohum %i', async (tohum) => {
    const r = uret(tohum * 7919);
    for (let id = 1; id <= 3; id++) await belgeEkle(r, id);
    const don = k.kaydet();
    for (let id = 4; id <= 8; id++) await belgeEkle(r, id);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000);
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

  it('saat düzelmişken belge kendisinden önceki canlı sayımın da önüne geçmez', async () => {
    await say(11, [[3, 50]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30], [4, 2]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000);
    await say(21, [[4, 2]], { bolum: [4] });
    await geriGetir([3, 4]);
    expect([k.bakiye(3), k.bakiye(4)]).toEqual([100, 2]);
    expect(siradakiler()).toEqual([11, 3, 4, 21]);
  });

  it('saat düzeldikten sonra kasada belge yoksa geri gelen mal sonraki sayımda beklenen adettedir', async () => {
    await fis(2, 'mal_kabul', [[4, 7]]);
    const don = k.kaydet();
    await fis(3, 'mal_kabul', [[3, 20]]);
    await fis(4, 'mal_kabul', [[3, 30]]);
    veritabaniniDondur(don);
    saatIleriydi(60 * 60_000);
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
    expect(sonuc).toMatchObject({ onarim: 1, kararsiz: 1, degisen: 1, kontrol: ['Ürün 4'] });
    expect(k.bakiye(3)).toBe(90);
    const kayit = k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'stok.geri_getir')!;
    expect([kayit.message.includes('; 1 sayım onarıldı,'), kayit.data!.onarilan]).toEqual([true, [12]]);

    // Yalnız kalan ürün listelenir: düzeltilen ürünün paneldeki farkı eski olsa da yeniden sorulmaz
    expect(await durum()).toEqual([0, 1, 0]);
    const o = (await onizle([])).json;
    expect(o).toMatchObject({ onarim: 0, degisen: 0, listeGorulmeli: true, liste: [{ name: 'Ürün 4', belirsiz: true }] });
    farkYaz(0);
    expect(await durum()).toEqual([1, 0, 0]);
    await geriGetir([]);
    expect([await durum(), k.bakiye(3), k.bakiye(4)]).toEqual([[0, 0, 0], 90, 10]);
  });

  it('sayımda bulunmayan ürün onarımda sıfırlanırsa önizleme bunu geri gelen mal saymaz', async () => {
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
    expect(onizleme.sifirlanan).toEqual([{ name: 'Ürün 5', depo: null, adet: 3, belge: 11, geri: false }]);
    expect(onizleme.liste).toMatchObject([{ name: 'Ürün 5', once: 3, sonra: 0, neden: 'sifirlandi' }]);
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
    expect(o).toMatchObject({ listeGorulmeli: true, sifirlanan: [], liste: [{ name: 'Ürün 5', once: 10, sonra: 10, belirsiz: true }, { name: 'Ürün 3', once: 100, sonra: 95, belirsiz: false }] });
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

  it('liste açıkken seçilen belgenin malı yeniden girilirse önizleme de geri getirme de geçmez, liste uyarıyla yenilenir', async () => {
    const secilen = await varsayilan();
    expect(secilen).toEqual([1, 2, 3, 11, 4]);
    const { parmak } = (await onizlemeIste(secilen)).json;
    await k.fis(31, 'mal_kabul', [[3, 100]]);
    await ret(() => onizlemeIste(secilen), 409, 'geri_degisti');
    await ret(() => getir({ belgeler: secilen, parmak }), 409, 'geri_degisti');
    expect(await varsayilan()).toEqual([]);
    // Uyarıyı görüp yine de seçen patronun önizlemesi açılır
    expect((await onizlemeIste([1], [1, 2, 3, 11, 4])).status).toBe(200);
    expect(k.bakiye(3)).toBe(100);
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

describe('onaylı belge kasada bekliyor', () => {
  /** Belge onaylı, ürün 6 bu kasada henüz yok */
  const urunuYok = () => k.db.update(k.schema.products).set({ extId: 'r999' }).where(eq(k.schema.products.id, k.u[6]!)).run();
  const urunuGeldi = () => k.db.update(k.schema.products).set({ extId: 'r6' }).where(eq(k.schema.products.id, k.u[6]!)).run();
  const onayli = (id: number, satirlar: [number, number][], ek: Record<string, unknown> = {}) => ({ id, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: iso(k.ilerle()), onaylayan: 'Onaylayan', satirlar: satirlar.map(([x, n]) => [x, null, null, n]), ...ek });
  /** #1 kaybolmuş; malı #31'e, kasada olmayan bir ürünle birlikte yeniden yazılmış */
  async function bekliyor() {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 10]]);
    veritabaniniDondur(don);
    urunuYok();
    const b = onayli(31, [[3, 10], [6, 1]]);
    await k.liste(b);
    expect((await kart()).bekleyenler.map((x) => [x.belge, x.neden])).toEqual([[31, 'urun_yok']]);
    return { don, b };
  }

  it('ürünü bu kasada olmayan belge beklerken eksik belgeler uyarıyla gelir, bekleyen belge söylenir', async () => {
    await bekliyor();
    const l = await k.h.ok<StokGeriListesiDTO>('patron', 'GET', YOL);
    expect([l.belgeler.map((b) => [b.belge, b.tekrarOlabilir]), l.bekleyenler]).toEqual([[[1, true]], [31]]);
    urunuGeldi();
    expect((await eksik()).map((b) => [b.belge, b.tekrarOlabilir])).toEqual([[1, true]]);
    expect([k.bakiye(3), k.bakiye(6)]).toEqual([10, 1]);
  });

  it('bekleyen sayım da eksik belgeleri işaretler', async () => {
    await fis(1, 'mal_kabul', [[3, 10]], { depo: DEPO });
    await eskiBitirme();
    expect(await varsayilan()).toEqual([1]);
    await k.liste(onayli(31, [], { tur: 'sayim', depo: 77, kapsam: 'tam', acilis: false, egitim: true, bitti: iso(k.simdi()), sayilmayanlar: 'degistirme', satirlar: [[3, null, null, 10, k.simdi(), 10]] }));
    expect((await kart()).bekleyenler.map((x) => [x.belge, x.neden])).toEqual([[31, 'depo_yok']]);
    expect(await varsayilan()).toEqual([]);
  });

  it('beklerken elle geri getirilen eskisi, sonra ikisi de kaybolursa seçili gelmez', async () => {
    const { don, b } = await bekliyor();
    await geriGetir([1]);
    k.ilerle();
    urunuGeldi();
    await k.liste(b);
    expect(k.bakiye(3)).toBe(20);
    k.panel.arsiv.push({ ...b, durum: 'uygulandi', egitim: true, uygulandi: iso(k.uygulanan(31)!.appliedAt), uygulanmayan: [] });
    veritabaniniDondur(don);
    expect((await eksik()).map((x) => [x.belge, x.tekrarOlabilir])).toEqual([[1, true], [31, true]]);
  });

  it('panelde az önce onaylanan belge liste açılırken ve geri getirirken alınır', async () => {
    const don = k.kaydet();
    await fis(1, 'mal_kabul', [[3, 10]]);
    veritabaniniDondur(don);
    const secilen = await varsayilan();
    expect(secilen).toEqual([1]);
    const { parmak } = (await onizlemeIste(secilen)).json;
    k.panel.belgeler = [onayli(31, [[3, 10]])];
    const r = await getir({ belgeler: secilen, parmak });
    expect([r.status, r.json.code]).toEqual([409, 'geri_degisti']);
    expect(k.bakiye(3)).toBe(10);
    k.panel.belgeler = [onayli(32, [[4, 5]])];
    expect((await eksik()).map((x) => [x.belge, x.tekrarOlabilir])).toEqual([[1, true]]);
    expect(k.bakiye(4)).toBe(5);
  });

  it('belge listesi alınamazsa liste açılmaz, geri getirme hiçbir şey yapmaz', async () => {
    await fis(1, 'mal_kabul', [[3, 10]]);
    await eskiBitirme();
    const { parmak } = (await onizle([1])).json;
    const asil = globalThis.fetch;
    globalThis.fetch = (async (i: string, x?: RequestInit) => (String(i).includes('stok/belgeler') ? new Response(null, { status: 500 }) : asil(i, x))) as typeof fetch;
    try {
      expect((await listele()).json.code).toBe('arsiv_okunamadi');
      const r = await getir({ belgeler: [1], parmak });
      expect([r.status, r.json.code, k.bakiye(3)]).toEqual([502, 'arsiv_okunamadi', 0]);
    } finally {
      globalThis.fetch = asil;
    }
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
    expect(await k.h.ok('patron', 'GET', YOL)).toEqual({ acik: false, belgeler: [], onarim: 0, kararsiz: 0, onarilamayan: 0 });
    await ret(() => onizle([1]), 409, 'geri_kapali');
    expect(k.panel.istekler).toEqual([]);
  });
});
