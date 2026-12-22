import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { paraAyarla } from '@shared/money';
import { addDays, businessDate } from '@shared/time';
import type { BootstrapDTO, DisplayStateDTO, IadeBelgesiDTO, IadeSiparisDTO, OrderDTO } from '@shared/types';
import { cesitliAd, SATIR_ADI_EN_COK } from '@shared/urun-alanlari';
import { vergiAyarla } from '@shared/vergi';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { displayOrder } from '../src/lib/estimate';
import { type Harness, PINS, startApp } from './harness';

/**
 * Mağazada renk ve beden ayrı satır: kalemin nitelik özeti satışta dondurulur, gün yükünde satır adına ve anahtara girer,
 * iade satırında görünür. Kafede, Türkçe mağazada ve bu sürümden önce yazılmış kalemde hiçbir şey değişmez: kapanmış gün
 * yeniden kurulunca gövdesi bayt bayt aynıdır (tests/lafmaliyet-gun.test.ts kafenin altın dosyası)
 */

describe('cesitliAd (shared/urun-alanlari.ts)', () => {
  it('ad · değerler [kod]; ek yoksa ad olduğu gibi (sınırı aşsa da)', () => {
    expect(cesitliAd('Deneme Tabak', 'Mavi · 28 cm')).toBe('Deneme Tabak · Mavi · 28 cm');
    expect(cesitliAd('Deneme Tabak', 'Mavi', 'DT-01')).toBe('Deneme Tabak · Mavi [DT-01]');
    expect(cesitliAd('Deneme Tabak', '', 'DT-01')).toBe('Deneme Tabak [DT-01]');
    for (const bos of [undefined, null, '']) expect(cesitliAd('Latte', bos)).toBe('Latte');
    expect(cesitliAd('x'.repeat(200), null)).toHaveLength(200);
  });

  it('panelin 160 karakter sınırını aşmaz: ad kısalır, çeşit ve kod kalır; simge ortadan bölünmez', () => {
    const uzun = cesitliAd('Deneme Tabak '.repeat(12).trim(), 'Mavi · 28 cm', 'DT-01');
    expect(uzun.length).toBeLessThanOrEqual(SATIR_ADI_EN_COK);
    expect(uzun).toMatch(/^Deneme Tabak .* · Mavi · 28 cm \[DT-01\]$/);
    const enUzun = cesitliAd('a'.repeat(120), Array.from({ length: 8 }, () => 'b'.repeat(60)).join(' · '), 'K'.repeat(40));
    expect(enUzun).toHaveLength(SATIR_ADI_EN_COK);
    expect(enUzun.endsWith(` [${'K'.repeat(40)}]`)).toBe(true);
    for (let n = 150; n <= 160; n++) expect(JSON.stringify(cesitliAd('🙂'.repeat(n / 2), 'Mavi')), String(n)).not.toMatch(/\\ud[89ab]/i);
  });
});

interface Satir {
  posName: string;
  qty: number;
  revenue: number;
  perakendeId?: number;
}
interface Govde {
  lines: Satir[];
  ikram: { posName: string }[];
  iptal: { posName: string }[];
  discountLines: { posName: string | null }[];
}

describe('kasa sunucusu: çeşitler ayrı satır', () => {
  let h: Harness;
  let mod: { db: typeof import('../server/db/client').db; schema: typeof import('../server/db/client').schema; lm: typeof import('../server/sync/lafmaliyet') };
  let nakitId = '';
  /** Profilin geçerli oranı: Türkiye'de 10, Kenya'da 16 */
  let kdvRate = 10;
  const gunler: Record<string, string> = {};

  beforeAll(async () => {
    h = await startApp();
    const client = await import('../server/db/client');
    mod = { db: client.db, schema: client.schema, lm: await import('../server/sync/lafmaliyet') };
    nakitId = mod.db.select().from(mod.schema.paymentMethods).all().find((m) => m.kind === 'nakit')!.id;
  }, 60_000);
  afterAll(() => {
    paraAyarla(null);
    vergiAyarla(null);
    h?.cleanup();
  });

  const urun = async (name: string, price: number, extId: string | null, nitelikler: string[] = [], sku: string | null = null) => {
    const kategori = mod.db.select().from(mod.schema.categories).all().find((c) => !c.extSource)!.id;
    const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: kategori, name: name.slice(0, 80), price, kdvRate });
    // Panelin menü eşitlemesi gibi: ad, nitelikler ve stok kodu dosyadaki yazımıyla ürün kaydına
    const attributes = nitelikler.length ? JSON.stringify(nitelikler.map((value, i) => ({ name: `N${i + 1}`, value }))) : null;
    mod.db.update(mod.schema.products).set({ name, attributes, sku, posName: null, ...(extId ? { extSource: 'panel' as const, extId } : {}) }).where(eq(mod.schema.products.id, id)).run();
    return id;
  };
  const sat = async (ids: string[], qty = 1) => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: ids.map((productId) => ({ productId, qty })) });
  };
  const ode = (o: OrderDTO) => h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakitId, amount: o.total - o.paid });
  const govdesi = (dayId: string) => mod.lm.buildDayPayload(dayId) as unknown as Govde;
  const gunAc = async (ad: string) => (gunler[ad] = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0, reason: 'Deneme' })).id);
  /** Bir tarihe tek Z: kapanan gün geçmişe alınır, sıradaki bugün açılır */
  const gunKapat = async (ad: string, date: string) => {
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: null });
    mod.db.update(mod.schema.businessDays).set({ date }).where(eq(mod.schema.businessDays.id, gunler[ad]!)).run();
  };
  const profil = async (p: unknown) => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin).catch(() => undefined);
  };
  const kalemler = (orderId: string) => mod.db.select().from(mod.schema.orderItems).where(eq(mod.schema.orderItems.orderId, orderId)).all();

  it('kafe ve Türkçe mağaza: özet yazılmaz, yanıtta alan yok, aynı adlılar bugünkü gibi tek satır', async () => {
    const dene = async (ad: string, date: string, ids: string[]) => {
      await gunAc(ad);
      const o = await sat(ids);
      expect(o.items.every((i) => !('nitelikOzeti' in i)), ad).toBe(true);
      expect(kalemler(o.id).map((i) => i.nitelikOzeti), ad).toEqual([null, null]);
      await ode(o);
      const g = govdesi(gunler[ad]!);
      expect(g.lines.map((l) => [l.posName, l.qty, l.perakendeId]), ad).toEqual([['DENEME TABAK', 2, undefined]]);
      await gunKapat(ad, date);
    };
    const ids = [await urun('Deneme Tabak', 50_000, 'r401', ['Mavi']), await urun('Deneme Tabak', 50_000, 'r402', ['Turuncu'])];
    await dene('kafe', '2026-08-01', ids);
    const { vergi: _vergi, ...tr } = { ...MAGAZA_PROFILI, ulke: 'TR', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr' };
    await profil(tr);
    await dene('trMagaza', '2026-08-02', ids);
  });

  it('mağaza: iki renk iki satır, her biri kendi perakende kimliğiyle; aynı ad ve renk stok koduyla ayrılır; adlar tekil ve en çok 160', async () => {
    await profil(MAGAZA_PROFILI);
    kdvRate = 16;
    await gunAc('magaza');
    const mavi = await urun('Deneme Tabak', 50_000, 'r501', ['Mavi', '28 cm'], 'DT-MAVI');
    const turuncu = await urun('Deneme Tabak', 50_000, 'r502', ['Turuncu', '28 cm'], 'DT-TURUNCU');
    // Aynı ad ve renk, farklı ölçü: dosyada ölçü yok, yalnız fiyatı ve stok kodu ayrı
    const kaseK = await urun('Deneme Kase', 30_000, 'r503', ['Krem'], 'DK-01');
    const kaseB = await urun('Deneme Kase', 40_000, 'r504', ['Krem'], 'DK-02');
    // Niteliksiz ve stok kodsuz iki ürün, yanında kasada açılmış adaşları
    const bardak1 = await urun('Deneme Bardak', 10_000, 'r505');
    const bardak2 = await urun('Deneme Bardak', 12_000, 'r506');
    const bardakYerel = await urun('Deneme Bardak', 15_000, null);
    // Adı ve nitelikleri sınırda iki ürün
    const uzunAd = `Deneme ${'Uzun '.repeat(30)}`.slice(0, 120).trim();
    const uzunNitelik = Array.from({ length: 8 }, (_, i) => `${i}`.repeat(60));
    const uzun1 = await urun(uzunAd, 70_000, 'r507', uzunNitelik, 'U'.repeat(39) + '1');
    const uzun2 = await urun(uzunAd, 70_000, 'r508', uzunNitelik, 'U'.repeat(39) + '2');

    const o = await sat([mavi, turuncu, kaseB, kaseK, bardak2, bardak1, bardakYerel, uzun1, uzun2]);
    expect(o.items.slice(0, 2).map((i) => [i.name, i.nitelikOzeti])).toEqual([['Deneme Tabak', 'Mavi · 28 cm'], ['Deneme Tabak', 'Turuncu · 28 cm']]);
    expect(o.items.find((i) => i.productId === bardak1)).not.toHaveProperty('nitelikOzeti');
    expect(kalemler(o.id).find((i) => i.productId === bardak1)!.nitelikOzeti).toBe('');
    await ode(o);
    await ode(await sat([mavi], 3));

    const g = govdesi(gunler.magaza!);
    const satirlar = Object.fromEntries(g.lines.map((l) => [l.posName, [l.qty, l.revenue, l.perakendeId]]));
    expect(satirlar).toMatchObject({
      'DENEME TABAK · Mavi · 28 cm': [4, 2000, 501],
      'DENEME TABAK · Turuncu · 28 cm': [1, 500, 502],
      'DENEME KASE · Krem [DK-01]': [1, 300, 503],
      'DENEME KASE · Krem [DK-02]': [1, 400, 504],
      'DENEME BARDAK [r505]': [1, 100, 505],
      'DENEME BARDAK [r506]': [1, 120, 506],
      'DENEME BARDAK': [1, 150, undefined],
    });
    expect(g.lines.map((l) => l.perakendeId).filter((n) => n === 507 || n === 508)).toHaveLength(2);
    // Panelin kuralı (day.ts posName): kırpılmış, 1–160 karakter, bir günde bir ada bir satır
    expect(new Set(g.lines.map((l) => l.posName.trim().replace(/\s+/g, ' '))).size).toBe(g.lines.length);
    for (const l of g.lines) expect(l.posName.length, l.posName).toBeLessThanOrEqual(160);
    expect(g.lines.reduce((a, l) => a + l.revenue, 0)).toBe(2000 + 500 + 700 + 370 + 1400);
  });

  it('ikram, iptal ve kalem indirimi satış satırının adını taşır', async () => {
    const urunler = mod.db.select().from(mod.schema.products).all();
    const id = (extId: string) => urunler.find((p) => p.extId === extId)!.id;
    const o = await sat([id('r503'), id('r504'), id('r501'), id('r502')]);
    const [kalem0, kalem1, kalem2] = o.items;
    await h.ok('mudur', 'POST', `/orders/${o.id}/items/${kalem0!.id}/comp`, { qty: 1, reason: 'Deneme', kind: 'ikram' });
    await h.ok('mudur', 'POST', `/orders/${o.id}/items/${kalem1!.id}/void`, { qty: 1, reason: 'Deneme' });
    const son = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items/${kalem2!.id}/discount`, { type: 'amount', value: 10_000, reason: 'Deneme' });
    await ode(son);
    const g = govdesi(gunler.magaza!);
    expect(g.ikram.map((x) => x.posName)).toEqual(['DENEME KASE · Krem [DK-01]']);
    expect(g.iptal.map((x) => x.posName)).toEqual(['DENEME KASE · Krem [DK-02]']);
    expect(g.discountLines.map((x) => x.posName)).toEqual(['DENEME TABAK · Mavi · 28 cm']);
  });

  it('özet satışta dondurulur: ürünün rengi sonradan değişse de kalem ve gün yükü eski renkle', async () => {
    mod.db.update(mod.schema.products).set({ attributes: JSON.stringify([{ name: 'N1', value: 'Lacivert' }]) }).where(eq(mod.schema.products.extId, 'r501')).run();
    const adlar = govdesi(gunler.magaza!).lines.map((l) => l.posName);
    expect(adlar).toContain('DENEME TABAK · Mavi · 28 cm');
    expect(adlar.join()).not.toContain('Lacivert');
  });

  it('müşteri ekranı: renk ve beden kendi alanında; panelin en uzun adı (120) ekrana gider; kafede alan yok', async () => {
    const boot = { products: [], settings: { sizeLabels: { M: 'Medium', L: 'Large' } } } as unknown as BootstrapDTO;
    const urunler = mod.db.select().from(mod.schema.products).all();
    const o = await sat(['r502', 'r506', 'r507'].map((x) => urunler.find((p) => p.extId === x)!.id));
    const ekran = displayOrder(boot, o, [], 'No. 1')!;
    expect(ekran.lines.map((l) => l.nitelik)).toEqual(['Turuncu · 28 cm', undefined, expect.stringMatching(/^0{60} · 1{60} · /)]);
    expect('nitelik' in ekran.lines[1]!).toBe(false);
    await h.ok('kasa', 'PUT', '/display/kasa', ekran);
    const gorunen = await h.ok<Extract<DisplayStateDTO, { kind: 'order' }>>('', 'GET', '/public/display/kasa');
    expect(gorunen.lines).toEqual(ekran.lines);
    expect(gorunen.lines[2]!.name.length).toBeGreaterThan(80);
    // Sonraki deneme günü kapatabilsin: satış iptal
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Deneme' });
  });

  it('bu sürümden önce yazılmış kalem (özet boş): kapanmış gün yeniden kurulunca eski adları ve satırları aynen', async () => {
    const { orderItems, orders } = mod.schema;
    const gunun = mod.db.select({ id: orders.id }).from(orders).where(eq(orders.dayId, gunler.magaza!)).all().flatMap((o) => kalemler(o.id));
    for (const i of gunun) mod.db.update(orderItems).set({ nitelikOzeti: null }).where(eq(orderItems.id, i.id)).run();
    const g = govdesi(gunler.magaza!);
    // Eski kural: aynı adlılar tek satır, farklı ürünlerdense kimliksiz
    const satir = (ad: string) => g.lines.filter((l) => l.posName === ad).map((l) => [l.qty, l.perakendeId]);
    expect(satir('DENEME TABAK')).toEqual([[7, undefined]]);
    expect(satir('DENEME KASE')).toEqual([[2, undefined]]);
    expect(satir('DENEME BARDAK')).toEqual([[3, undefined]]);
    expect(JSON.stringify(g)).not.toMatch(/ · (Mavi|Turuncu|Krem)| \[/);
    for (const i of gunun) mod.db.update(orderItems).set({ nitelikOzeti: i.nitelikOzeti }).where(eq(orderItems.id, i.id)).run();
  });

  it('iade: önceki günün fişinde ve iade belgesinde kalem rengiyle; belgenin adı gün yükünün iade bloğuna da öyle gider', async () => {
    await gunKapat('magaza', addDays(businessDate(Date.now()), -1));
    await profil({ ...MAGAZA_PROFILI, ozellikler: [...MAGAZA_PROFILI.ozellikler, 'iade'] });
    await gunAc('iade');
    const { orders } = mod.schema;
    const fis = mod.db.select({ id: orders.id }).from(orders).where(eq(orders.dayId, gunler.magaza!)).all()[0]!;
    const d = await h.ok<IadeSiparisDTO>('kasa', 'GET', `/iade/siparis/${fis.id}`);
    expect(d.lines.slice(0, 3).map((l) => l.name)).toEqual(['Deneme Tabak · Mavi · 28 cm', 'Deneme Tabak · Turuncu · 28 cm', 'Deneme Kase · Krem']);
    const l = d.lines[1]!;
    const b = await h.ok<IadeBelgesiDTO>('mudur', 'POST', '/iade', { orderId: fis.id, lines: [{ itemId: l.itemId, qty: 1, restock: true }], reason: 'vazgecti', payments: [{ methodId: nakitId, amount: l.net }] });
    expect(b.lines.map((x) => x.name)).toEqual(['Deneme Tabak · Turuncu · 28 cm']);
  });

  /** Kalemin özeti satıştan sonra boşaltılır: güncellemeden önce satılmış gibi */
  const eskiKalem = (o: OrderDTO) => mod.db.update(mod.schema.orderItems).set({ nitelikOzeti: null }).where(eq(mod.schema.orderItems.orderId, o.id)).run();
  const satirlari = (gun: string) => govdesi(gunler[gun]!).lines.map((l) => [l.posName, l.qty, l.perakendeId]);

  it('adı ve rengi aynı iki ürün: yalnız iptal ya da ikram edilen kendi koduyla görünür, satılan öbürününkiyle karışmaz', async () => {
    await gunKapat('iade', '2026-08-03');
    const s1 = await urun('Deneme Sepet', 30_000, 'r511', ['Krem'], 'DS-01');
    const s2 = await urun('Deneme Sepet', 40_000, 'r512', ['Krem'], 'DS-02');
    await gunAc('iptalli');
    const o = await sat([s2, s1]);
    await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items/${o.items[0]!.id}/void`, { qty: 1, reason: 'Yanlış okutuldu' }));
    expect(satirlari('iptalli')).toEqual([['DENEME SEPET · Krem [DS-01]', 1, 511]]);
    expect(govdesi(gunler.iptalli!).iptal.map((x) => x.posName)).toEqual(['DENEME SEPET · Krem [DS-02]']);
    await gunKapat('iptalli', '2026-08-04');

    await gunAc('ikramli');
    const o2 = await sat([s2, s1]);
    await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o2.id}/items/${o2.items[0]!.id}/comp`, { qty: 1, reason: 'Deneme', kind: 'ikram' }));
    expect(satirlari('ikramli')).toEqual([['DENEME SEPET · Krem [DS-01]', 1, 511]]);
    expect(govdesi(gunler.ikramli!).ikram.map((x) => x.posName)).toEqual(['DENEME SEPET · Krem [DS-02]']);
    await gunKapat('ikramli', '2026-08-05');
  });

  it('adı ve rengi aynı iki ürün ayrı günlerde satılsa da hep kendi adıyla: bir ad iki ürüne gitmez', async () => {
    const urunler = mod.db.select().from(mod.schema.products).all();
    const id = (extId: string) => urunler.find((p) => p.extId === extId)!.id;
    const gunSat = async (ad: string, date: string, ids: string[]) => {
      await gunAc(ad);
      await ode(await sat(ids));
      const l = satirlari(ad).sort((a, b) => Number(a[2]) - Number(b[2]));
      await gunKapat(ad, date);
      return l;
    };
    const birinci = ['DENEME SEPET · Krem [DS-01]', 1, 511];
    const ikinci = ['DENEME SEPET · Krem [DS-02]', 1, 512];
    expect(await gunSat('yalniz1', '2026-08-06', [id('r511')])).toEqual([birinci]);
    expect(await gunSat('yalniz2', '2026-08-07', [id('r512')])).toEqual([ikinci]);
    expect(await gunSat('ikisi', '2026-08-08', [id('r511'), id('r512')])).toEqual([birinci, ikinci]);
    // Kasada açılmış adaş adını korur; panelin ürünü onun satılmadığı gün de koduyla
    const panelin = await urun('Deneme Kutu', 10_000, 'r513', [], 'KT-01');
    const yerel = await urun('Deneme Kutu', 10_000, null);
    expect(await gunSat('yalnizPanel', '2026-08-09', [panelin])).toEqual([['DENEME KUTU [KT-01]', 1, 513]]);
    expect(await gunSat('yalnizYerel', '2026-08-10', [yerel])).toEqual([['DENEME KUTU', 1, undefined]]);
    // Gün içinde adı değişen ürün: kalemler satıştaki adıyla, aynı ada düşenler yine ayrılır
    await gunAc('adDegisti');
    const [f1, f2] = [await urun('Deneme Fincan', 10_000, 'r514', ['Gri'], 'DF-01'), await urun('Deneme Fincan', 10_000, 'r515', ['Gri'], 'DF-02')];
    await ode(await sat([f1, f2]));
    mod.db.update(mod.schema.products).set({ name: 'Deneme Fincan Yeni' }).where(eq(mod.schema.products.id, f1)).run();
    expect(satirlari('adDegisti').map((l) => l[0]).sort()).toEqual(['DENEME FINCAN · Gri [DF-01]', 'DENEME FINCAN · Gri [DF-02]']);
    await gunKapat('adDegisti', '2026-08-11');
  });

  it('gün ortasında güncellenen kasa: niteliksiz ürünün eski ve yeni kalemleri tek satır, gereksiz kod ya da "(yerel)" yok', async () => {
    const mum = await urun('Deneme Mum', 10_000, 'r600', [], 'DM-01');
    const poset = await urun('Deneme Poset', 10_000, null);
    const urunler = mod.db.select().from(mod.schema.products).all();
    const [bardak1, bardak2] = ['r505', 'r506'].map((x) => urunler.find((p) => p.extId === x)!.id) as [string, string];
    await gunAc('karisik');
    const eski = await sat([mum, poset]);
    eskiKalem(eski);
    await ode(eski);
    // Yeni kalemi yalnız iptal: satılan eski satırın adıyla
    const iptalli = await sat([poset, mum]);
    await ode(await h.ok<OrderDTO>('mudur', 'POST', `/orders/${iptalli.id}/items/${iptalli.items[1]!.id}/void`, { qty: 1, reason: 'Deneme' }));
    expect(satirlari('karisik').sort()).toEqual([['DENEME MUM', 1, 600], ['DENEME POSET', 2, undefined]]);
    expect(govdesi(gunler.karisik!).iptal.map((x) => x.posName)).toEqual(['DENEME MUM']);
    await ode(await sat([mum]));
    expect(satirlari('karisik').sort()).toEqual([['DENEME MUM', 2, 600], ['DENEME POSET', 2, undefined]]);
    // Günleri birleştiren elle liste de aynı kuralla
    expect(mod.lm.salesLines([gunler.karisik!]).map((l) => [l.posName, l.qty]).sort()).toEqual([['DENEME MUM', 2], ['DENEME POSET', 2]]);

    // Adaşı olan ürünün eski kalemi de yeni satırına katılır; yalnız eski kalemi olan adaş eski adıyla kalır
    const eskiAdas = await sat([bardak1, bardak2]);
    eskiKalem(eskiAdas);
    await ode(eskiAdas);
    await ode(await sat([bardak1]));
    expect(satirlari('karisik').filter((l) => String(l[0]).includes('BARDAK'))).toEqual([['DENEME BARDAK [r505]', 2, 505], ['DENEME BARDAK', 1, 506]]);
  });
});
