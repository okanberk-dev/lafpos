import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';
import { stoguBosalt } from './stogu-bosalt';

/**
 * Mağaza kasasının iç depoları, defter katmanı (stok sözleşmesi seviye 3; server/services/stok.ts, docs/03-ENTEGRASYON.md
 * §4l): hareket yer taşır (boş: Mağaza), toplam (`stock_balances`) her yerde değişir, deponun bakiyesi ayrıca tutulur,
 * Mağaza'nınki türetilir (toplam − depolar). Depo transferi satır başına iki hareketle toplamı değiştirmez ve kaynakta stok
 * aramaz. Satış yer bilmez (Mağaza). Deneme günü silme depo bakiyelerine dokunmaz; "Denemeyi bitir" depo bakiyelerini
 * siler, depo listesini bırakır. Yönetim › Stok okumaları (yere göre liste ve döküm, depolar, hareketin yeri ve dağılım).
 * Belge katmanı (panel belgesinin okunması, sayım, bildirimler) tests/stok-belgesi-depo.test.ts
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('göç (drizzle/0038_magaza_ic_depo.sql)', () => {
  it('yalnız ekleme: iki yeni tablo, bir dizin, hareketlere boş bırakılabilir yer sütunu', async () => {
    const sql = src('drizzle/0038_magaza_ic_depo.sql');
    const komutlar = sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim().split('\n')[0]!.replace(/ \($/, ''))
      .sort();
    expect(komutlar).toEqual([
      'ALTER TABLE `stock_moves` ADD `location_id` integer;',
      'CREATE INDEX `stock_location_balances_location_idx` ON `stock_location_balances` (`location_id`);',
      'CREATE TABLE `stock_location_balances`',
      'CREATE TABLE `stock_locations`',
    ]);
    expect(sql).not.toMatch(/(^|;|breakpoint)\s*(DROP|UPDATE|DELETE|INSERT|PRAGMA)\b/im);
    // Kanalın sürüm listesi bu göçü ileri uyumlu sayar (önceki sürüme bilinçli dönüş açık kalır)
    const { gocUyumu } = await import(/* @vite-ignore */ new URL('../scripts/kasa/windows/kurulum/surum-gecmisi.mjs', import.meta.url).href);
    expect(gocUyumu(sql)).toEqual({ ileriUyumlu: true, neden: null });
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
let stok: typeof import('../server/services/stok');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
  stok = await import('../server/services/stok');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;
const toplam = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty;
const yerde = (id: string, depo: number) => client.db.select().from(client.schema.stockLocationBalances).all().find((b) => b.productId === id && b.locationId === depo)?.qty;
/** Mağaza'nın bakiyesi: toplam − ürünün bütün depo bakiyeleri */
const magazada = (id: string) =>
  (toplam(id) ?? 0) -
  client.db
    .select()
    .from(client.schema.stockLocationBalances)
    .all()
    .filter((b) => b.productId === id)
    .reduce((a, b) => a + b.qty, 0);
const hareketler = (ref: string) =>
  client.db
    .select()
    .from(client.schema.stockMoves)
    .all()
    .filter((m) => m.ref === ref);

/** Panel belgesinin hareketlerini tek işlemde yazar (belge katmanının yaptığı gibi) */
function yaz(ref: string, satirlar: { productId: string; qty: number; type: 'mal_kabul' | 'cikis' | 'transfer' | 'sayim'; locationId?: number | null }[]) {
  const now = Date.now();
  client.tx((t) => {
    for (const s of satirlar) stok.belgeHareketiYaz(t, { ...s, ref, effectiveAt: now }, now);
  });
}

describe('mağaza kasasında (Kenya, stok açık): defter', () => {
  const ids = { nevresim: '', havlu: '', perde: '', kat: '' };
  const ARKA = 7;
  const UST = 12;

  beforeAll(async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(PERAKENDE_KE));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
    ids.kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej 200x220', price: 500000, barcode: '6001234567890', sku: 'NV-BEJ-200' });
    ids.havlu = await yeni({ name: 'Havlu Gri 70x140', price: 120000, barcode: '6001234567906', sku: 'HV-GRI-70' });
    ids.perde = await yeni({ name: 'Perde Beyaz 140x260', price: 300000, barcode: '6001234567913', sku: 'PR-BYZ-140' });
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  });

  it('depo listesi: ekler, adı, kodu ve etkinliği değişince günceller, aynıysa yazmaz, listede olmayanı silmez', () => {
    const now = Date.now();
    expect(client.tx((t) => stok.depolariYaz(t, [{ id: ARKA, ad: 'Arka depo', kod: 'ARKA', aktif: true }, { id: UST, ad: 'Ust kat', kod: null, aktif: true }], now))).toBe(2);
    expect(client.tx((t) => stok.depolariYaz(t, [{ id: ARKA, ad: 'Arka depo', kod: 'ARKA', aktif: true }], now + 1))).toBe(0);
    expect(client.tx((t) => stok.depolariYaz(t, [{ id: UST, ad: 'Üst kat', kod: 'UST', aktif: false }], now + 2))).toBe(1);
    expect(client.tx((t) => stok.depolariYaz(t, [], now + 3))).toBe(0);
    expect(client.db.select().from(client.schema.stockLocations).all()).toEqual([
      { id: ARKA, name: 'Arka depo', code: 'ARKA', active: true, updatedAt: now },
      { id: UST, name: 'Üst kat', code: 'UST', active: false, updatedAt: now + 2 },
    ]);
    expect(stok.stokDepolari(client.db)).toEqual([
      { id: ARKA, name: 'Arka depo', code: 'ARKA', active: true, urunSayisi: 0 },
      { id: UST, name: 'Üst kat', code: 'UST', active: false, urunSayisi: 0 },
    ]);
  });

  it('1. depolu mal kabul: toplam ve depo artar, Mağaza değişmez', () => {
    yaz('901', [{ productId: ids.nevresim, qty: 10, type: 'mal_kabul' }]);
    expect([toplam(ids.nevresim), magazada(ids.nevresim)]).toEqual([10, 10]);
    yaz('902', [{ productId: ids.nevresim, qty: 24, type: 'mal_kabul', locationId: ARKA }]);
    expect(toplam(ids.nevresim)).toBe(34);
    expect(yerde(ids.nevresim, ARKA)).toBe(24);
    expect(magazada(ids.nevresim)).toBe(10);
    expect(hareketler('902').map((m) => [m.type, m.qty, m.locationId])).toEqual([['mal_kabul', 24, ARKA]]);
    // Yeri boş belge hareketi: yer sütunu boş
    expect(hareketler('901').map((m) => m.locationId)).toEqual([null]);
  });

  it('2. transfer depodan Mağaza\'ya: toplam aynı, depo düşer, satır başına iki transfer hareketi, ref belge', () => {
    yaz('903', [
      { productId: ids.nevresim, qty: -6, type: 'transfer', locationId: ARKA },
      { productId: ids.nevresim, qty: 6, type: 'transfer', locationId: null },
    ]);
    expect(toplam(ids.nevresim)).toBe(34);
    expect(yerde(ids.nevresim, ARKA)).toBe(18);
    expect(magazada(ids.nevresim)).toBe(16);
    expect(hareketler('903').map((m) => [m.productId, m.type, m.qty, m.locationId, m.ref])).toEqual([
      [ids.nevresim, 'transfer', -6, ARKA, '903'],
      [ids.nevresim, 'transfer', 6, null, '903'],
    ]);
  });

  it('3. hareketi olmayan üründe transfer: toplam satırı 0 ile açılır, depo eksiye düşer, engel yok', () => {
    expect(toplam(ids.havlu)).toBeUndefined();
    yaz('904', [
      { productId: ids.havlu, qty: -3, type: 'transfer', locationId: UST },
      { productId: ids.havlu, qty: 3, type: 'transfer', locationId: ARKA },
    ]);
    expect(toplam(ids.havlu)).toBe(0);
    expect(yerde(ids.havlu, UST)).toBe(-3);
    expect(yerde(ids.havlu, ARKA)).toBe(3);
    expect(magazada(ids.havlu)).toBe(0);
  });

  it('5. depoda malı olan ürünün satışı: yalnız toplam ve Mağaza düşer, depo değişmez, hareketin yeri boş', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ids.nevresim, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
    expect(toplam(ids.nevresim)).toBe(32);
    expect(yerde(ids.nevresim, ARKA)).toBe(18);
    expect(magazada(ids.nevresim)).toBe(14);
    expect(hareketler(o.id).map((m) => [m.type, m.qty, m.locationId])).toEqual([['satis', -2, null]]);
  });

  it('6. deneme günü silme: toplam kalan hareketlerden, depo bakiyeleri aynı', async () => {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ids.nevresim, qty: 5 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total });
    expect(toplam(ids.nevresim)).toBe(27);
    const { sayimlariYenidenKur } = await import('../server/services/stok-yeniden-kur');
    expect(client.tx((t) => sayimlariYenidenKur(t, [o.id]))?.silinenHareket).toBe(1);
    const kalan = client.db
      .select()
      .from(client.schema.stockMoves)
      .all()
      .filter((m) => m.productId === ids.nevresim)
      .reduce((a, m) => a + m.qty, 0);
    expect(toplam(ids.nevresim)).toBe(kalan);
    expect(toplam(ids.nevresim)).toBe(32);
    expect(yerde(ids.nevresim, ARKA)).toBe(18);
    expect(yerde(ids.havlu, UST)).toBe(-3);
  });

  it('yere göre liste: Mağaza toplam eksi depolar, depoda yalnız kaydı olanlar, bilinmeyen depo boş; süzgeçler gösterilen adette', () => {
    // Örnek ürünler çok: üç ürünü 6001234567 barkod önekiyle ararız
    const uc = (depo?: 'magaza' | number) => stok.stokListesi(client.db, { ara: '6001234567', ...(depo !== undefined ? { depo } : {}) }).satirlar.map((s) => [s.productId, s.qty, s.tracked]);
    // Yer verilmezse bugünkü liste (toplam)
    expect(uc()).toEqual([
      [ids.havlu, 0, true],
      [ids.nevresim, 32, true],
      [ids.perde, 0, false],
    ]);
    // Mağaza: ürün kümesi bugünkü (hareketsiz ürün izlenmiyor), adet toplam eksi depolar
    expect(uc('magaza')).toEqual([
      [ids.havlu, 0, true],
      [ids.nevresim, 14, true],
      [ids.perde, 0, false],
    ]);
    expect(stok.stokListesi(client.db, { depo: 'magaza' }).toplam).toBe(stok.stokListesi(client.db, {}).toplam);
    expect(stok.stokListesi(client.db, { depo: 'magaza', sayfa: 1 }).sayfa).toBe(1);
    const arka = stok.stokListesi(client.db, { depo: ARKA });
    expect(arka.satirlar.map((s) => [s.productId, s.qty, s.tracked])).toEqual([
      [ids.havlu, 3, true],
      [ids.nevresim, 18, true],
    ]);
    expect(arka.toplam).toBe(2);
    expect(stok.stokListesi(client.db, { depo: UST }).satirlar.map((s) => [s.productId, s.qty])).toEqual([[ids.havlu, -3]]);
    expect(stok.stokListesi(client.db, { depo: 999 })).toMatchObject({ satirlar: [], toplam: 0, tam: null });
    // Durum seçilen yerin adedine bakar
    expect(stok.stokListesi(client.db, { depo: UST, durum: 'eksi' }).toplam).toBe(1);
    expect(stok.stokListesi(client.db, { depo: ARKA, durum: 'eksi' }).toplam).toBe(0);
    expect(stok.stokListesi(client.db, { depo: ARKA, durum: 'az', esik: 5 }).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect(stok.stokListesi(client.db, { depo: 'magaza', durum: 'biten' }).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect(stok.stokListesi(client.db, { depo: 'magaza', durum: 'az', esik: 14 }).satirlar.map((s) => s.productId)).toEqual([ids.nevresim]);
    expect(stok.stokListesi(client.db, { depo: 'magaza', durum: 'az', esik: 13 }).toplam).toBe(0);
    // Toplamda biten değil (32), Mağaza'da 14: süzgeç yere göre
    expect(stok.stokListesi(client.db, { durum: 'biten' }).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    // Arama ve okuyucunun tam kodu seçilen yerde
    expect(stok.stokListesi(client.db, { depo: ARKA, ara: 'havlu' }).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect(stok.stokListesi(client.db, { depo: ARKA, ara: 'nv-bej-200' }).tam).toMatchObject({ productId: ids.nevresim, qty: 18 });
    // Okutulan ürün seçilen depoda yoksa da gelir (ekran geçmişini açar, "hiçbir ürünün barkodu değil" demez): o depoda
    // adedi 0, izlenmiyor; liste yine yalnız o deponun ürünleri
    const ustteYok = stok.stokListesi(client.db, { depo: UST, ara: '6001234567890' });
    expect(ustteYok.tam).toEqual({ productId: ids.nevresim, name: 'Nevresim takımı Bej 200x220', barcode: '6001234567890', sku: 'NV-BEJ-200', onSale: true, qty: 0, tracked: false, updatedAt: null });
    expect([ustteYok.satirlar, ustteYok.toplam]).toEqual([[], 0]);
    expect(stok.stokListesi(client.db, { depo: UST, ara: 'nv-bej-200', durum: 'eksi' }).tam).toMatchObject({ productId: ids.nevresim, qty: 0, tracked: false });
    expect(stok.stokListesi(client.db, { depo: UST, ara: '6001234567913' }).tam).toMatchObject({ productId: ids.perde, qty: 0, tracked: false });
    expect(stok.stokListesi(client.db, { depo: 999, ara: '6001234567906' }).tam).toMatchObject({ productId: ids.havlu, qty: 0, tracked: false });
    // Depoda olan üründe deponun satırı; hiçbir ürünün kodu olmayan metin yine null
    expect(stok.stokListesi(client.db, { depo: UST, ara: '6001234567906' }).tam).toMatchObject({ productId: ids.havlu, qty: -3, tracked: true });
    expect(stok.stokListesi(client.db, { depo: UST, ara: '6001234567999' }).tam).toBeNull();
    expect(stok.stokListesi(client.db, { depo: UST, ara: '600123456789' }).tam).toBeNull();
    expect(stok.stokListesi(client.db, { depo: 'magaza', ara: '6001234567890' }).tam).toMatchObject({ productId: ids.nevresim, qty: 14 });
    // Döküm aynı kural ve sırayla
    expect(stok.stokDokumu(client.db, {}, 100, ARKA).map((s) => [s.productId, s.qty])).toEqual([
      [ids.havlu, 3],
      [ids.nevresim, 18],
    ]);
    expect(stok.stokDokumu(client.db, { durum: 'eksi' }, 100, UST).map((s) => s.productId)).toEqual([ids.havlu]);
    expect(stok.stokDokumu(client.db, {}, 100, 'magaza').find((s) => s.productId === ids.nevresim)?.qty).toBe(14);
    expect(stok.stokDepolari(client.db).map((d) => [d.id, d.urunSayisi])).toEqual([
      [ARKA, 2],
      [UST, 1],
    ]);
  });

  it('hareket geçmişi: depodaki harekette yer, Mağaza\'dakinde anahtar yok; dağılım yalnız depo kaydı varken', () => {
    const g = stok.stokHareketleri(client.db, ids.nevresim, {});
    const transfer = g.hareketler.filter((m) => m.type === 'transfer');
    expect(transfer.map((m) => [m.qty, m.depo])).toEqual([
      [6, undefined],
      [-6, { id: ARKA, name: 'Arka depo' }],
    ]);
    expect('depo' in transfer[0]!).toBe(false);
    expect(g.hareketler.filter((m) => m.type === 'satis').every((m) => !('depo' in m))).toBe(true);
    expect(g.dagilim).toEqual({ magaza: 14, depolar: [{ id: ARKA, name: 'Arka depo', qty: 18 }] });
    expect(stok.stokHareketleri(client.db, ids.havlu, {}).dagilim).toEqual({
      magaza: 0,
      depolar: [
        { id: ARKA, name: 'Arka depo', qty: 3 },
        { id: UST, name: 'Üst kat', qty: -3 },
      ],
    });
    // Deposuz üründe anahtar hiç yok (yanıt bugünkü)
    yaz('905', [{ productId: ids.perde, qty: 4, type: 'mal_kabul' }]);
    const perde = stok.stokHareketleri(client.db, ids.perde, {});
    expect('dagilim' in perde).toBe(false);
    expect(Object.keys(perde.hareketler[0]!)).toEqual(['id', 'qty', 'type', 'at', 'effectiveAt', 'orderNo', 'ref', 'userName']);
  });

  it('panele hiçbir istek gitmedi', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('7. denemenin stok silmesi: hareketler, bakiyeler, uygulanan belgeler ve depo bakiyeleri boş; depo listesi kalır', async () => {
    client.db.insert(client.schema.stockDocsApplied).values({ panelDocId: 902, kind: 'mal_kabul', isaret: 1, appliedAt: Date.now() }).run();
    expect(client.db.select().from(client.schema.stockLocationBalances).all().length).toBeGreaterThan(0);
    const x = await h.ok<{ summary: { expectedCash: number } | null }>('patron', 'GET', '/cash/day');
    await h.ok('patron', 'POST', '/cash/day/close', { countedCash: x.summary?.expectedCash ?? 0 });
    // Kasa, mağazanın stoğunu silecek bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); silmenin stok adımları doğrudan
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'stok_korunuyor']);
    await stoguBosalt();
    expect(client.db.select().from(client.schema.stockMoves).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockBalances).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockDocsApplied).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockLocationBalances).all()).toEqual([]);
    expect(client.db.select().from(client.schema.stockLocations).all().map((d) => d.id)).toEqual([ARKA, UST]);
  });
});
