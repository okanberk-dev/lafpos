import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DenemeStatusDTO, DenemeStokOnizlemeDTO, StokHareketleriDTO } from '@shared/types';
import { DK, DEPO, ekKayitEkle, type Gecis, gecisSemasi, STOKLU, STOKSUZ, type StokluKasa, stokluKasa, YENI_PIN } from './stoklu-kasa';
import { PINS } from './harness';

/**
 * Mağazanın denemesini stoğu ve sayımları koruyarak bitirme (server/services/deneme-stoklu.ts, server/services/stok-yeniden-kur.ts;
 * docs/03-ENTEGRASYON.md §4.3), panel seviye 4 konuşurken; panelin seviye 3'te kaldığı hâl
 * tests/deneme-stoklu-uyku.test.ts'te. Sınananlar: örnek hesaplar; aynı geçmişin deneme satışlı ve satışsız hâli aynı stoğu
 * verir; silinen ve kalan tabloların dökümü; retlerin ve yarıda kalan her adımın veritabanını değiştirmemesi; önizleme; gün
 * silme; yarım kalmış geçiş; panele giden mesaj
 */

const YOL = '/admin/deneme/bitir-stoklu';
interface Sonuc {
  already: boolean;
  backup: string | null;
  code: string;
  error: string;
  anahtar?: string;
  finalized?: boolean;
  deleted: Record<string, number> | null;
  purged?: Record<string, number>;
  stok: { kalan: Record<string, number>; silinen: Record<string, number>; degisen: number; kontrol: string[]; panelDisi: string[] };
}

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

const onizle = (ek = '') => k.h.call<DenemeStokOnizlemeDTO & { code: string }>('patron', 'GET', `${YOL}${ek}`);
const bitirGovde = (g: Record<string, unknown>) => k.h.call<Sonuc>('patron', 'POST', YOL, { pin: PINS.patron, newPin: YENI_PIN, ...g });
/** Açık günü kapatır, önizler, bitirir */
async function bitir(g: Record<string, unknown> = {}) {
  if (k.db.select().from(k.schema.businessDays).all().some((d) => d.closedAt == null)) await k.gunKapat();
  const o = await onizle(g.purgeReal ? '?purgeReal=1' : '');
  expect(o.status, JSON.stringify(o.json)).toBe(200);
  const r = await bitirGovde({ parmak: o.json.parmak, gordum: true, ...g });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  expect(r.json.already).toBe(false);
  // Önizlemenin söylediği ile olan aynı
  expect(r.json.stok.degisen).toBe(o.json.degisen);
  expect(r.json.stok.kalan).toEqual(o.json.kalan);
  expect(r.json.stok.silinen).toEqual(o.json.silinen);
  return { onizleme: o.json, sonuc: r.json };
}
/** Hiçbir satır ve hiçbir yedek değişmeden reddedilir */
async function ret(istek: () => Promise<{ status: number; json: { code: string } }>, status: number, code: string) {
  const once = [k.goruntu(), k.yedekler()];
  const r = await istek();
  expect([r.status, r.json.code]).toEqual([status, code]);
  expect([k.goruntu(), k.yedekler()]).toEqual(once);
}
const gercekSqlite = () => 'function' in k.c.sqlite;
const kutudakiGecisler = () => k.db.select().from(k.schema.outbox).orderBy(k.schema.outbox.id).all().filter((r) => r.target === ('lafmaliyet-stok-gecis' as typeof r.target)).map((r) => (r.payload as unknown as { govde: Gecis }).govde);
/** Kasa panele yeni sormuş (özet, panel 24 saat içinde yanıt verdiyse gider) ve kuyruk boşalmış */
const gonder = async () => {
  await k.soru();
  await k.gonder();
};
const satirSayisi = (ad: string) => (k.goruntu()[ad] ?? []).length;

describe('örnek hesaplar: deneme satışları hiç olmamış gibi', () => {
  beforeEach(() => k.gunAc());

  it('satış sayımdan önce', async () => {
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    await k.say(11, [[3, 100]]);
    expect(k.satirlari(11, 3)).toEqual([5]);
    const { onizleme } = await bitir();
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([100, [0]]);
    expect(onizleme.liste).toEqual([]);
    expect(kutudakiGecisler()[0]!.duzeltmeler).toEqual([[11, 3, 100, 0]]);
  });

  it('satış sayım sürerken ve bittikten sonra', async () => {
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 2]]);
    const okutma = k.ilerle();
    await k.satis([[3, 1]]);
    await k.say(11, [[3, 100]], { an: okutma });
    await k.satis([[3, 4]]);
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[2], 95]);
    const { onizleme } = await bitir();
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([100, [0]]);
    expect(onizleme.liste).toMatchObject([{ productId: k.u[3], once: 95, sonra: 100, neden: 'sayim', belirsiz: false, rafaBak: false }]);
  });

  it('sayılmayan ürün sıfırlanmış: satırı büyür, adet 0 kalır', async () => {
    await k.fis(1, 'mal_kabul', [[3, 10], [4, 1]]);
    await k.satis([[3, 4]]);
    await k.say(11, [[4, 1]], { sifirla: true });
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[-6], 0]);
    await bitir();
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[-10], 0]);
  });

  it('sayım anında adedi 0 olduğundan satırı olmayan ürüne sıfırlama satırı eklenir; sonraki sayım onun üstüne kurulur', async () => {
    await k.fis(1, 'mal_kabul', [[3, 5], [4, 1], [5, 8]]);
    await k.satis([[3, 5], [5, 8]]);
    await k.say(11, [[4, 1]], { sifirla: true });
    expect([k.satirlari(11, 3), k.satirlari(11, 5)]).toEqual([[], []]);
    await k.say(12, [[3, 3], [4, 1]]);
    expect(k.satirlari(12, 3)).toEqual([3]);
    const { onizleme } = await bitir();
    expect([k.satirlari(11, 3), k.satirlari(12, 3), k.bakiye(3)]).toEqual([[-5], [3], 3]);
    expect([k.satirlari(11, 5), k.bakiye(5)]).toEqual([[-8], 0]);
    expect(onizleme.liste).toEqual([]);
    expect(kutudakiGecisler()[0]!.duzeltmeler).toEqual([[11, 3, 5, -5], [11, 5, 8, -8]]);
  });

  it('sayımın dışında bırakılan ve kapsamında olmayan ürün: satış geri gelir', async () => {
    await k.fis(1, 'mal_kabul', [[3, 10], [4, 10], [5, 1]]);
    await k.satis([[3, 10], [4, 10]]);
    await k.say(11, [[5, 1]], { bolum: [5] });
    await k.say(12, [[5, 1]]);
    await bitir();
    expect([k.bakiye(3), k.bakiye(4), k.satirlari(11, 3), k.satirlari(12, 4)]).toEqual([10, 10, [], []]);
  });

  it('sayımdan önceki depo transferi yerinde kalır', async () => {
    await k.fis(1, 'mal_kabul', [[3, 50]]);
    await k.satis([[3, 5]]);
    await k.fis(2, 'transfer', [[3, 20]], { hedefDepo: DEPO });
    await k.say(11, [[3, 30]]);
    expect(k.satirlari(11, 3)).toEqual([5]);
    await bitir();
    expect([k.bakiye(3), k.depoda(3), k.satirlari(2, 3)]).toEqual([50, 20, [-20, 20]]);
  });

  it('sayımdan sonra uygulanan, sayımdan önce tarihli mal kabul sayımın üstüne eklenir', async () => {
    const eski = k.simdi();
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    await k.say(11, [[3, 100]]);
    await k.fis(2, 'mal_kabul', [[3, 20]], { an: eski });
    await bitir();
    expect([k.bakiye(3), k.satirlari(2, 3)]).toEqual([120, [20]]);
  });

  it('bir ürünün iki panel satırı: fark baş satırda düzelir', async () => {
    await k.fis(1, 'mal_kabul', [[1, 60]]);
    await k.satis([[1, 4]]);
    await k.say(11, [[1, 30], [2, 20]]);
    expect(k.satirlari(11, 1)).toEqual([-6]);
    await bitir();
    expect([k.satirlari(11, 1), k.bakiye(1)]).toEqual([[-10], 50]);
    expect(kutudakiGecisler()[0]!.duzeltmeler).toEqual([[11, 1, 40, -10]]);
  });

  it('sayımdan önce satılıp sonra iptal edilen ürün: adet sayıldığı gibi kalır, rafa bakılacaklarda', async () => {
    await k.fis(1, 'mal_kabul', [[3, 100], [4, 7]]);
    const s = await k.satis([[3, 5]]);
    await k.say(11, [[3, 95], [4, 7]]);
    await k.iptal(s);
    expect(k.bakiye(3)).toBe(100);
    const { onizleme, sonuc } = await bitir();
    expect(k.bakiye(3)).toBe(95);
    expect(onizleme.liste).toMatchObject([{ productId: k.u[3], once: 100, sonra: 95, rafaBak: true, belirsiz: false }]);
    expect(sonuc.stok.kontrol).toEqual(['Ürün 3']);
  });
});

describe('yan yana: aynı mağaza geçmişi deneme satışlı ve satışsız', () => {
  /** Tohumlu rastgele: her koşu aynı */
  const rastgele = (tohum: number) => () => {
    tohum = (tohum + 0x6d2b79f5) | 0;
    let x = Math.imul(tohum ^ (tohum >>> 15), 1 | tohum);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  /** Aynı tohum aynı belgeleri verir; satışlar ayrı üreteçten, `satisli` değilse yapılmaz ama saat aynı ilerler */
  async function gecmis(tohum: number, satisli: boolean) {
    const r = rastgele(tohum);
    const s = rastgele(tohum + 1000);
    const sec = (l: number[], f = r) => l.filter(() => f() < 0.6);
    const urunler = [1, 3, 4, 5, 6];
    const satilan: Awaited<ReturnType<StokluKasa['satis']>>[] = [];
    let gunSatislari: typeof satilan = [];
    const sat = async () => {
      const l = sec(urunler, s).map((x): [number, number] => [x, 1 + Math.floor(s() * 6)]);
      const iptalMi = s() < 0.25;
      if (!satisli || !l.length) return;
      const o = await k.satis(l);
      satilan.push(o);
      gunSatislari.push(o);
      if (iptalMi) await k.iptal(gunSatislari.shift()!);
    };
    await k.gunAc();
    await k.fis(1, 'mal_kabul', urunler.map((x) => [x, 20 + Math.floor(r() * 30)]));
    for (let i = 0; i < 14; i++) {
      await sat();
      const z = r();
      const id = 100 + i;
      if (z < 0.2) await k.fis(id, 'mal_kabul', [[3, 1 + Math.floor(r() * 9)], ...sec([4, 5, 6]).map((x): [number, number] => [x, 5])], r() < 0.4 ? { depo: DEPO } : {});
      else if (z < 0.3) await k.fis(id, 'cikis', [[4, 1 + Math.floor(r() * 3)]]);
      else if (z < 0.45) await k.fis(id, 'transfer', [[5, 1 + Math.floor(r() * 5)], [1, 2]], { hedefDepo: DEPO });
      else if (z < 0.85) {
        const adet = sec([1, 2, 3, 4, 5, 6]).map((x): [number, number] => [x, Math.floor(r() * 40)]);
        if (!adet.length) adet.push([6, 3]);
        await k.say(id, adet, { sifirla: r() < 0.6, ...(r() < 0.25 ? { bolum: [...new Set([3, 4, ...adet.map((x) => x[0])])] } : {}) }, sat);
      } else await k.say(id, sec([3, 5, 6]).concat([4]).map((x): [number, number] => [x, Math.floor(r() * 10)]), { depo: DEPO, sifirla: r() < 0.5 });
      if (i === 7) {
        await k.gunKapat();
        k.ertesiGun();
        await k.gunAc();
        gunSatislari = [];
      }
    }
    await sat();
    const satisSayisi = satilan.length;
    await bitir();
    // Panelin gördüğü satırlar: uygulandi bildirimindeki farklar, üstüne devrin düzeltmeleri
    const panelin = new Map<string, number>();
    for (const g of k.giden('belge/uygulandi') as unknown as { belge: number; uygulanan: [number, number][] }[]) if (k.uygulanan(g.belge)!.kind === 'sayim') for (const [x, fark] of g.uygulanan) panelin.set(`${g.belge}:${x}`, fark);
    await gonder();
    expect(k.panel.hatalar).toEqual([]);
    for (const g of k.giden('gecis') as unknown as Gecis[]) for (const [b, x, , fark] of g.duzeltmeler) panelin.set(`${b}:${x}`, fark);
    const sirali = (l: unknown[]) => l.map((x) => JSON.stringify(x)).sort();
    const { db, schema } = k;
    const ozet = k.giden('ozet').at(-1) as { bakiyeler: unknown[]; depoBakiyeleri: unknown[]; egitim: boolean; neden: string };
    return {
      satisSayisi,
      stok: {
        bakiye: sirali(db.select().from(schema.stockBalances).all().filter((b) => b.qty !== 0).map((b) => [b.productId, b.qty])),
        depo: sirali(db.select().from(schema.stockLocationBalances).all().filter((b) => b.qty !== 0).map((b) => [b.productId, b.locationId, b.qty])),
        hareket: sirali(db.select().from(schema.stockMoves).all().filter((m) => m.qty !== 0).map((m) => [m.productId, m.qty, m.type, m.ref, m.locationId])),
        belge: sirali(db.select().from(schema.stockDocsApplied).all().map((b) => [b.panelDocId, b.kind, b.egitim])),
        panelin: sirali([...panelin].filter(([, n]) => n !== 0)),
        ozet: [sirali(ozet.bakiyeler.filter((b) => (b as number[])[1] !== 0)), sirali(ozet.depoBakiyeleri), ozet.egitim, ozet.neden],
      },
    };
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])('geçmiş %i: bitince aynı stok, aynı belgeler, panelde aynı satırlar', async (tohum) => {
    const satisli = await gecmis(tohum, true);
    sifirla();
    await k.soru();
    k.panel.istekler = [];
    const satissiz = await gecmis(tohum, false);
    expect(satisli.satisSayisi).toBeGreaterThan(3);
    expect(satissiz.satisSayisi).toBe(0);
    expect(satisli.stok).toEqual(satissiz.stok);
  }, 60_000);
});

/** Her tür kaydı olan deneme: borçlu müşteri, adres, rezervasyon, iade, kasa hareketi, belgeler */
async function doluDeneme() {
  const { h } = k;
  await k.gunAc();
  await k.fis(1, 'mal_kabul', [[3, 100], [4, 20], [5, 9]]);
  await k.fis(2, 'transfer', [[4, 5]], { hedefDepo: DEPO });
  await k.fis(3, 'cikis', [[5, 2]]);
  const musteri = await h.ok<{ id: string }>('kasa', 'POST', '/customers', { name: 'Örnek Müşteri', phone: '0700000001' });
  await h.ok('kasa', 'POST', `/customers/${musteri.id}/addresses`, { title: 'Ev', address: 'Örnek sokak 1' });
  const o = await k.satis([[3, 5], [10, 1]]);
  await k.satis([[4, 2]], { musteri: musteri.id });
  await h.ok('mudur', 'POST', '/cash/movements', { kind: 'giris', amount: 5000, reason: 'Örnek' });
  k.db.insert(k.schema.customerLedger).values({ id: 'ELLE', customerId: musteri.id, kind: 'duzeltme', amount: 700, createdAt: k.simdi() }).run();
  k.db.update(k.schema.customers).set({ balance: 700 + 2000, stamps: 3 }).where(eq(k.schema.customers.id, musteri.id)).run();
  await k.say(11, [[3, 100], [4, 15], [5, 7]]);
  await k.gunKapat();
  k.ertesiGun();
  await k.gunAc();
  await h.ok('mudur', 'POST', '/iade', { orderId: o.id, lines: [{ itemId: o.items[0]!.id, qty: 1, restock: true }], reason: 'vazgecti', payments: [{ methodId: k.nakit, amount: 1000 }] });
  await k.satis([[3, 1], [5, 2]]);
  await k.gunKapat();
  return { musteri: musteri.id };
}

describe('silinen ve kalan', () => {
  it('yalnız deneme satışları silinir; belgeler, ürünler, müşteriler, personel ve panele gidecekler kalır', async () => {
    const { musteri } = await doluDeneme();
    expect([satirSayisi('returns'), satirSayisi('orders'), satirSayisi('business_days')]).toEqual([1, 3, 2]);
    const once = k.goruntu();
    const { sonuc } = await bitir();
    const sonra = k.goruntu();
    for (const ad of ['orders', 'order_items', 'payments', 'fiscal_receipts', 'platform_orders', 'room_sessions', 'parked_sales', 'returns', 'return_items', 'return_payments', 'exchanges', 'cash_movements', 'shift_counts', 'business_days']) expect([ad, sonra[ad]], ad).toEqual([ad, []]);
    // Aynen kalanlar
    for (const ad of ['products', 'categories', 'customer_addresses', 'reservations', 'stock_locations', 'payment_methods', 'tables', 'product_no_return']) expect(sonra[ad], ad).toEqual(once[ad]);
    // Defter: satış hareketleri gider, belgelerinki numarasıyla kalır; yalnız sayımın farkı değişebilir
    const SATIS = ['satis', 'iptal', 'iade', 'iade_hasarli'];
    const belgeler = (g: typeof once) => g.stock_moves!.filter((m) => !SATIS.includes(m.type as string));
    expect(sonra.stock_moves!.filter((m) => SATIS.includes(m.type as string))).toEqual([]);
    expect(belgeler(sonra).filter((m) => m.type !== 'sayim')).toEqual(belgeler(once).filter((m) => m.type !== 'sayim'));
    const sayim = (g: typeof once) => belgeler(g).filter((m) => m.type === 'sayim').map((m) => ({ ...m, qty: 0, original_qty: 0 }));
    expect(sayim(sonra)).toEqual(sayim(once));
    expect(sonra.stock_docs_applied).toEqual(once.stock_docs_applied!.map((d) => ({ ...d, egitim: 0 })));
    expect([k.bakiye(3), k.bakiye(4), k.depoda(4), k.bakiye(5)]).toEqual([100, 20, 5, 7]);
    // Müşteri: elle yazılan borç kalır, deneme satışınınki gider; damga, ziyaret ve harcama sıfır
    expect(sonra.customers).toEqual(once.customers!.map((m) => ({ ...m, balance: 700, stamps: 0, visits: 0, total_spent: 0, last_visit_at: null })));
    expect(sonra.customer_ledger!.map((x) => x.id)).toEqual(['ELLE']);
    expect(sonra.customers![0]!.id).toBe(musteri);
    // Denetim: satışa ait satır kalmaz, ötekiler aynen
    const kalan = new Set(sonra.audit_log!.map((x) => x.id));
    const silinenler = once.audit_log!.filter((x) => !kalan.has(x.id));
    expect(silinenler.length).toBeGreaterThan(0);
    expect(silinenler.every((x) => x.order_id != null || /^(order|item|payment|cash|day|iade|customer\.collect)/.test(x.action as string)), JSON.stringify(silinenler.map((x) => x.action))).toBe(true);
    expect(sonra.audit_log!.filter((x) => x.order_id != null)).toEqual([]);
    expect(sonra.audit_log!.filter((x) => /^stok\./.test(x.action as string))).toEqual(once.audit_log!.filter((x) => /^stok\./.test(x.action as string)));
    // Sonuç ve kayıt sayılarla
    const sayilar = { kalan: { sayim: 1, malKabul: 1, cikis: 1, transfer: 1, urun: 3, adet: 127, musteri: 1 }, silinen: { satis: 3, odeme: 3, iade: 1, gun: 2, kasaHareketi: once.cash_movements!.length } };
    expect(sonuc.stok).toMatchObject(sayilar);
    const kayit = k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'deneme.bitir')!;
    expect(kayit.message).toContain('3 deneme satışı, 3 ödeme, 1 iade, 2 gün silindi; 1 sayım, 1 mal kabul, 1 stok çıkışı, 1 depo transferi kaldı');
    expect(kayit.data).toMatchObject({ stokDuzeltildi: true, stok: sayilar, backup: sonuc.backup });
    // Yedek silmeden önceki hâldir
    const Veri = (await import('better-sqlite3')).default;
    const y = new Veri(sonuc.backup!, { readonly: true });
    expect([y.prepare('select count(*) from orders').pluck().get(), y.prepare('select count(*) from stock_moves').pluck().get()]).toEqual([3, once.stock_moves!.length]);
    y.close();
  });

  it('gerçek kullanım başlar: örnek PIN kapanır, yeni satış ve yeni sayım doğru stoktan yürür, belge yeniden uygulanmaz', async () => {
    await doluDeneme();
    await bitir();
    expect(k.ayar.getSettings()).toMatchObject({ demoMode: false });
    expect(k.ayar.getSettings().liveSince).not.toBeNull();
    expect(k.db.select().from(k.schema.users).all().filter((x) => x.active).map((x) => x.role)).toEqual(['patron']);
    await k.h.login('patron', YENI_PIN);
    k.db.update(k.schema.users).set({ active: true }).run();
    for (const w of ['kasa', 'mudur'] as const) await k.h.login(w, PINS[w]);
    await k.gonder();
    await k.gunAc();
    await k.satis([[3, 4]]);
    expect(k.bakiye(3)).toBe(96);
    // Panel eski belgeyi yine listelese de ikinci kez uygulanmaz
    const n = satirSayisi('stock_moves');
    k.panel.belgeler = [{ id: 1, surum: 1, tur: 'mal_kabul', durum: 'onaylandi', onaylandi: new Date(k.simdi()).toISOString(), onaylayan: 'Onaylayan', satirlar: [[3, null, null, 100]] }];
    k.panel.isaret++;
    await k.soru();
    expect(satirSayisi('stock_moves')).toBe(n);
    await k.say(21, [[3, 90]]);
    expect([k.satirlari(21, 3), k.bakiye(3), k.uygulanan(21)!.egitim]).toEqual([[-6], 90, false]);
  });

  it('panele giden: aynı işlemde yazılan devir ve gerçek kipte stok özeti', async () => {
    await doluDeneme();
    k.panel.istekler = [];
    await bitir();
    const [g, ...baska] = kutudakiGecisler();
    expect(baska).toEqual([]);
    expect(gecisSemasi.safeParse(g).success).toBe(true);
    expect(g).toMatchObject({ v: 4, sube: 'marina', neden: 'deneme_bitti', duzeltmeler: [[11, 3, 100, 0], [11, 4, 15, 0]] });
    expect(g!.belgeler.map((b) => b[0]).sort((a, b) => a - b)).toEqual([1, 2, 3, 11]);
    await gonder();
    expect(k.giden('gecis')).toHaveLength(1);
    expect(k.giden('ozet').at(-1)).toMatchObject({ v: 4, egitim: false, neden: 'belge', bakiyeler: expect.arrayContaining([[3, 100], [4, 20], [5, 7]]), depoBakiyeleri: [[DEPO, 4, 5]] });
  });

  it('ürün geçmişinde düzeltme satırı: ilk adet ile şimdiki', async () => {
    await doluDeneme();
    await bitir();
    await k.h.login('patron', YENI_PIN);
    const { hareketler } = await k.h.ok<StokHareketleriDTO>('patron', 'GET', `/stock/${k.u[3]}/moves`);
    expect(hareketler.map((m) => [m.type, m.qty, m.ilkAdet ?? null])).toEqual([['sayim', 0, 5], ['mal_kabul', 100, null]]);
    expect(hareketler.every((m) => m.type === 'sayim' || !('ilkAdet' in m))).toBe(true);
  });
});

describe('retler: hiçbir satır değişmez, yedek alınmaz', () => {
  beforeEach(doluDeneme);
  const iste = (g: Record<string, unknown> = {}) => bitirGovde({ parmak: 'x', gordum: true, ...g });

  it('PIN, kişi ve gün', async () => {
    const parmak = (await onizle()).json.parmak;
    expect((await iste({ parmak, pin: '0000' })).json.code).toBe('pin_invalid');
    await ret(() => k.h.call('mudur', 'POST', YOL, { pin: PINS.mudur, newPin: YENI_PIN, parmak }), 403, 'patron_only');
    await ret(() => k.h.call('mudur', 'GET', YOL), 403, 'patron_only');
    await ret(() => iste({ parmak, newPin: undefined }), 422, 'new_pin_required');
    k.ertesiGun();
    await k.gunAc();
    await ret(() => iste({ parmak }), 409, 'day_open');
    await ret(() => onizle(), 409, 'day_open');
  });

  it('mağaza stoğu kapalı', async () => {
    await k.profiliKur(STOKSUZ);
    await ret(() => iste(), 409, 'stok_kapali');
    await ret(() => onizle(), 409, 'stok_kapali');
    await k.profiliKur(STOKLU);
  });

  it('panel devri duyurmamış: seviye 3 ya da hiç yanıt yok', async () => {
    const parmak = (await onizle()).json.parmak;
    k.panel.v = 3;
    k.panel.isaret++;
    await k.soru();
    await ret(() => iste({ parmak }), 409, 'panel_eski');
    await ret(() => onizle(), 409, 'panel_eski');
    k.db.delete(k.schema.syncState).where(eq(k.schema.syncState.key, 'stok.belgeler')).run();
    await ret(() => iste({ parmak }), 409, 'panel_eski');
  });

  it('sayımın ayrıntısı alınmamış; alınınca yol açılır', async () => {
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).where(eq(k.schema.stockDocsApplied.panelDocId, 11)).run();
    await ret(() => iste(), 409, 'sayim_ayrintisi');
    await ret(() => onizle(), 409, 'sayim_ayrintisi');
    // Panelin "yok" yanıtı da cevaptır
    await k.soru();
    expect((await onizle()).status).toBe(200);
  });

  it('önizlemeden sonra değişen her şey: satış, belge, müşteri, ürün; parmak izi olmayan eski istek', async () => {
    const parmak = (await onizle()).json.parmak;
    expect((await onizle()).json.parmak).toBe(parmak);
    await ret(() => iste({ parmak: undefined }), 409, 'sayilar_degisti');
    // Önizleme başka seçenekle alınmış
    k.db.update(k.schema.products).set({ hidden: true }).where(eq(k.schema.products.id, k.u[6]!)).run();
    await ret(() => iste({ parmak }), 409, 'sayilar_degisti');
    k.db.update(k.schema.products).set({ hidden: false }).where(eq(k.schema.products.id, k.u[6]!)).run();
    await k.fis(5, 'mal_kabul', [[6, 1]]);
    await ret(() => iste({ parmak }), 409, 'sayilar_degisti');
    const yeni = (await onizle()).json.parmak;
    k.ertesiGun();
    await k.gunAc();
    await k.satis([[3, 1]]);
    await k.gunKapat();
    await ret(() => iste({ parmak: yeni }), 409, 'sayilar_degisti');
    expect((await iste({ parmak: (await onizle()).json.parmak })).status).toBe(200);
  });

  it.each(['denetim', 'fis', 'platform', 'rezervasyon'] as const)('pencerede yazan her sayı izin içinde: önizlemeden sonra %s değişirse yeniden bakılır', async (tur) => {
    const once = (await onizle()).json;
    ekKayitEkle(k, tur);
    await ret(() => iste({ parmak: once.parmak }), 409, 'sayilar_degisti');
    const o = (await onizle()).json;
    expect(o.ek).toEqual({ ...once.ek, [tur]: once.ek[tur] + 1 });
    expect((await iste({ parmak: o.parmak })).status).toBe(200);
  });

  it('yedek alınırken pencerede yazan bir sayı değişirse silmenin işlemi reddeder', async () => {
    const { parmak } = (await onizle()).json;
    const patron = k.db.select().from(k.schema.users).all().find((x) => x.role === 'patron')!;
    const { denemeyiStokluBitir } = await import('../server/services/deneme-stoklu');
    ekKayitEkle(k, 'denetim');
    const once = [k.goruntu(), k.ayar.getSettings()];
    expect(() => denemeyiStokluBitir({ id: patron.id, name: patron.name, role: 'patron' } as Parameters<typeof denemeyiStokluBitir>[0], { newPin: YENI_PIN, parmak }, 'yedek.db')).toThrow(expect.objectContaining({ code: 'sayilar_degisti' }));
    expect([k.goruntu(), k.ayar.getSettings()]).toEqual(once);
  });

  it('yedek alınırken belge uygulanırsa silmenin işlemi reddeder', async () => {
    const parmak = (await onizle()).json.parmak;
    const patron = k.db.select().from(k.schema.users).all().find((x) => x.role === 'patron')!;
    const { denemeyiStokluBitir, stokluBitirmeDenetimi } = await import('../server/services/deneme-stoklu');
    const kisi = { id: patron.id, name: patron.name, role: 'patron' } as Parameters<typeof denemeyiStokluBitir>[0];
    expect(stokluBitirmeDenetimi(kisi, { newPin: YENI_PIN, parmak })).toEqual({ already: false });
    await k.fis(6, 'mal_kabul', [[6, 1]]);
    const once = k.goruntu();
    expect(() => denemeyiStokluBitir(kisi, { newPin: YENI_PIN, parmak }, 'yedek.db')).toThrow(expect.objectContaining({ code: 'sayilar_degisti' }));
    k.panel.v = 3;
    expect(k.goruntu()).toEqual(once);
  });

  it('yedek alınamazsa ya da denetimden geçmezse hiçbir şey silinmez, bozuk dosya kalmaz', async ({ skip }) => {
    skip(!gercekSqlite(), 'demoda diske yedek yazılmaz');
    const parmak = (await onizle()).json.parmak;
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    const yedek = vi.spyOn(k.c.sqlite, 'backup').mockRejectedValueOnce(new Error('disk dolu'));
    await ret(() => iste({ parmak }), 500, 'backup_failed');
    // Dosya yazıldı ama içi eksik
    const Veri = (await import('better-sqlite3')).default;
    yedek.mockImplementationOnce(async (dosya: string) => {
      const y = new Veri(dosya);
      y.exec('create table orders (id text)');
      y.close();
      return { totalPages: 1, remainingPages: 0 };
    });
    await ret(() => iste({ parmak }), 500, 'backup_failed');
    yedek.mockRestore();
    sessiz.mockRestore();
  });

  it('eski yollar stoklu mağazayı hiçbir hâlde bitirmez: eski istek, deneme kipi kapalı, stok kapalı', async () => {
    const eski = () => k.h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: YENI_PIN, parmak: 'x', gordum: true });
    await ret(eski, 409, 'sayfa_eski');
    await k.h.ok('patron', 'PUT', '/admin/settings', { demoMode: false });
    await ret(eski, 409, 'sayfa_eski');
    await k.profiliKur(STOKSUZ);
    await ret(eski, 409, 'sayfa_eski');
    await k.profiliKur(STOKLU);
    expect(await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme')).toMatchObject({ bitirilemez: 'stok_korunuyor', stokKorunur: true, stokSilinebilir: true });
    // Deneme kipi elle kapatılmış olsa da yeni yol stoğu koruyarak bitirir
    const { sonuc } = await bitir();
    expect(sonuc.stok.kalan).toMatchObject({ sayim: 1, malKabul: 1 });
    expect(k.bakiye(3)).toBe(100);
  });
});

describe('yarıda kalma ve yineleme', () => {
  it('herhangi bir adım başarısız olursa veritabanı bütünüyle eskisi gibi', async ({ skip }) => {
    skip(!gercekSqlite(), 'tetikleyicinin işlevi yalnız better-sqlite3’te');
    await doluDeneme();
    await k.fis(7, 'mal_kabul', [[6, 4]]);
    k.db.insert(k.schema.outbox).values({ target: 'lafmaliyet', kind: 'gun', dedupeKey: 'gun:2026-12-10', payload: {}, createdAt: 1, nextAttemptAt: 1 }).run();
    const once = k.goruntu();
    const o = (await onizle()).json;
    // Bitirmenin dokunduğu her tablo ve işlem bir kez sırayla bozulur
    const kayit: string[] = [];
    k.c.sqlite.function('iz', { varargs: true }, (x: unknown) => (kayit.push(String(x)), 1));
    const tetikler: string[] = [];
    for (const ad of Object.keys(once)) for (const islem of ['insert', 'update', 'delete']) {
      k.c.sqlite.exec(`create temp trigger "iz_${ad}_${islem}" before ${islem} on main."${ad}" begin select iz('${ad}:${islem}'); end`);
      tetikler.push(`iz_${ad}_${islem}`);
    }
    await onizle();
    for (const x of tetikler) k.c.sqlite.exec(`drop trigger "${x}"`);
    const adimlar = [...new Set(kayit)].filter((x) => !x.startsWith('sessions:'));
    expect(adimlar).toEqual(expect.arrayContaining(['stock_moves:delete', 'stock_moves:update', 'stock_balances:insert', 'stock_balances:update', 'orders:delete', 'returns:delete', 'business_days:delete', 'customers:update', 'customer_ledger:delete', 'audit_log:delete', 'audit_log:insert', 'outbox:insert', 'outbox:delete', 'stock_docs_applied:update', 'users:update', 'settings:insert']));
    const sessiz = vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const x of adimlar) {
      const [ad, islem] = x.split(':');
      k.c.sqlite.exec(`create temp trigger bozuk before ${islem} on main."${ad}" begin select raise(abort, 'bozuk'); end`);
      const r = await bitirGovde({ parmak: o.parmak, gordum: true });
      k.c.sqlite.exec('drop trigger bozuk');
      expect([x, r.status, r.json.code]).toEqual([x, 500, 'silme_geri_alindi']);
      expect(k.goruntu(), x).toEqual(once);
    }
    // Yazılan değer sonradan başka çıkarsa: yazdıktan sonraki denetim yakalar
    for (const [ad, govde] of [
      ['stock_moves', 'after update on main.stock_moves when new.type = \'sayim\' and new.original_qty is not null begin update stock_moves set qty = new.qty + 1 where id = new.id and qty = new.qty; end'],
      ['stock_balances', 'after update on main.stock_balances begin update stock_balances set qty = new.qty + 1 where product_id = new.product_id; end'],
      ['mal_kabul', 'after delete on main.stock_moves begin update stock_moves set qty = qty + 1 where type = \'mal_kabul\'; end'],
    ]) {
      k.c.sqlite.exec(`create temp trigger bozuk ${govde}`);
      const r = await bitirGovde({ parmak: o.parmak, gordum: true });
      k.c.sqlite.exec('drop trigger bozuk');
      expect([ad, r.status, r.json.code]).toEqual([ad, 500, 'silme_geri_alindi']);
      expect(k.goruntu(), ad).toEqual(once);
    }
    sessiz.mockRestore();
    // Ayarlar da eskisi gibi okunur; hemen ardından bitirme çalışır
    expect(k.ayar.getSettings()).toMatchObject({ demoMode: true });
    expect((await bitirGovde({ parmak: o.parmak, gordum: true })).status).toBe(200);
  }, 60_000);

  it('iki kez basma ve ikinci pencere: bir kez biter, ikincisi hiçbir şeye dokunmaz', async () => {
    await doluDeneme();
    const { parmak } = (await onizle()).json;
    const yedek = k.yedekler().length;
    const [a, b] = await Promise.all([bitirGovde({ parmak, gordum: true }), bitirGovde({ parmak, gordum: true })]);
    expect([a.json.already, b.json.already].sort()).toEqual([false, true]);
    expect(kutudakiGecisler()).toHaveLength(1);
    // Kullanılan yedek bitmeden önceki hâldir; ikinci isteğinki kalmaz
    expect(k.yedekler()).toHaveLength(yedek + 1);
    const once = k.goruntu();
    await k.h.login('patron', YENI_PIN);
    const tekrar = await k.h.call<Sonuc>('patron', 'POST', YOL, { pin: YENI_PIN, parmak });
    expect([tekrar.status, tekrar.json.already]).toEqual([200, true]);
    expect((await onizle()).json.code).toBe('already_live');
    expect(k.goruntu().orders).toEqual(once.orders);
    expect(k.goruntu().stock_moves).toEqual(once.stock_moves);
  });

  it('önizleme ve dosyası hiçbir şey yazmaz', async () => {
    await doluDeneme();
    const once = [k.goruntu(), k.yedekler(), k.ayar.getSettings()];
    const o = (await onizle()).json;
    expect(o).toMatchObject({ listeGorulmeli: false, panelDisi: [], silinen: { satis: 3 }, kalan: { sayim: 1 } });
    const csv = await k.h.call<string>('patron', 'GET', `${YOL}.csv?dil=en`);
    expect(csv.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(csv.json).toContain('Product');
    expect(csv.json).toContain('Quantity after');
    for (const x of o.liste) expect(csv.json).toContain(x.name);
    expect(o.liste.length).toBeGreaterThan(0);
    expect((await k.h.call('mudur', 'GET', `${YOL}.csv`)).status).toBe(403);
    expect([k.goruntu(), k.yedekler(), k.ayar.getSettings()]).toEqual(once);
  });
});

describe('karar verilemeyen ve panele yazılamayan ürünler', () => {
  it('ayrıntısı olmayan sayım: sıfırlama satırı uydurulmaz, ürün başta listelenir, liste görülmeden bitmez', async () => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 5], [4, 6]]);
    await k.satis([[3, 5], [4, 1]]);
    await k.say(11, [[4, 5]], { sifirla: true });
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).run();
    k.panel.arsiv = [];
    await k.soru();
    await k.gunKapat();
    const o = (await onizle()).json;
    expect(o.listeGorulmeli).toBe(true);
    expect(o.liste[0]).toMatchObject({ productId: k.u[3], belirsiz: true, rafaBak: true, once: 0, sonra: 5 });
    await ret(() => bitirGovde({ parmak: o.parmak }), 409, 'liste_gorulmedi');
    const r = await bitirGovde({ parmak: o.parmak, gordum: true });
    expect(r.json.stok.kontrol).toContain('Ürün 3');
    expect([k.bakiye(3), k.bakiye(4), k.satirlari(11, 3)]).toEqual([5, 5, []]);
    // Ayrıntısız sayımın düzeltmesi panele gitmez, belgesi gider
    expect(kutudakiGecisler()[0]).toMatchObject({ duzeltmeler: [] });
    expect(kutudakiGecisler()[0]!.belgeler).toHaveLength(2);
  });

  it('panelin kataloğunda olmayan ürün mesajı bozmaz: dışarıda kalır, adıyla listelenir, kasada doğrudur', async () => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 5], [4, 1], [5, 2]]);
    await k.satis([[3, 5], [5, 2]]);
    await k.say(11, [[4, 1]], { sifirla: true });
    k.db.update(k.schema.products).set({ extSource: null, extId: null }).where(eq(k.schema.products.id, k.u[3]!)).run();
    k.panel.katalog.delete(3);
    const { onizleme, sonuc } = await bitir();
    k.panel.katalog.add(3);
    expect([onizleme.panelDisi, sonuc.stok.panelDisi]).toEqual([['Ürün 3'], ['Ürün 3']]);
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([0, [-5]]);
    expect(kutudakiGecisler()[0]!.duzeltmeler).toEqual([[11, 5, 2, -2]]);
    await k.gonder();
    expect(k.panel.hatalar).toEqual([]);
  });

  it('500’den çok belgenin bildirimi ulaşmamışken: ulaşmayanlar ve düzeltmeleri önce, her belge bir kez', async () => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 50]]);
    await k.satis([[3, 5]]);
    k.panel.kapali = true;
    const { db, schema } = k;
    // Ulaşmış 100 belge, ardından panel yanıt vermezken 620 belge
    k.tx((t) => {
      for (let id = 1000; id < 1720; id++) t.insert(schema.stockDocsApplied).values({ panelDocId: id, kind: 'mal_kabul', isaret: 1, appliedAt: k.simdi() + id, egitim: true, sira: 0, reportedAt: id < 1100 ? 1 : null }).run();
    });
    k.panel.kapali = false;
    await k.say(11, [[3, 50]]);
    db.update(schema.stockDocsApplied).set({ reportedAt: null }).where(eq(schema.stockDocsApplied.panelDocId, 11)).run();
    await bitir();
    const g = kutudakiGecisler();
    expect(g.map((x) => x.belgeler.length)).toEqual([500, 222]);
    expect(g.every((x) => gecisSemasi.safeParse(x).success)).toBe(true);
    const sira = g.flatMap((x) => x.belgeler.map((b) => b[0]));
    expect(new Set(sira).size).toBe(722);
    const ulasmis = (id: number) => id === 1 || (id >= 1000 && id < 1100);
    expect(sira.slice(0, 621).some(ulasmis)).toBe(false);
    expect(sira.slice(621).every(ulasmis)).toBe(true);
    // Düzeltme, belgesiyle aynı mesajda ya da ondan sonra
    const belgeninki = g.findIndex((x) => x.belgeler.some((b) => b[0] === 11));
    const duzeltmeninki = g.findIndex((x) => x.duzeltmeler.some((d) => d[0] === 11));
    expect(duzeltmeninki).toBeGreaterThanOrEqual(belgeninki);
    await k.gonder();
    expect(k.panel.hatalar).toEqual([]);
    expect(k.giden('gecis')).toHaveLength(2);
  });
});

describe('deneme gününü silme', () => {
  const sil = (g: { id: string; date: string }) => k.h.call<{ code: string; stok?: { degisen: number; kontrol: string[]; panelDisi: string[] } }>('patron', 'POST', `/cash/days/${g.id}/delete`, { confirmDate: g.date });
  async function ikiGun() {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    const bir = await k.gunKapat();
    k.ertesiGun();
    await k.gunAc();
    await k.satis([[3, 3]]);
    await k.say(11, [[3, 100]]);
    await k.satis([[3, 1]]);
    const iki = await k.gunKapat();
    return { bir, iki };
  }

  it('sayım düzelir, panele yalnız düzeltme gider, özet deneme kipinde kalır, belgenin deneme işareti değişmez', async () => {
    const { bir } = await ikiGun();
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[8], 99]);
    const r = await sil(bir);
    expect([r.status, r.json.stok]).toEqual([200, { degisen: 0, kontrol: [], panelDisi: [] }]);
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[3], 99]);
    expect(kutudakiGecisler()).toMatchObject([{ neden: 'gun_silindi', belgeler: [], duzeltmeler: [[11, 3, 97, 3]] }]);
    expect(k.db.select().from(k.schema.stockDocsApplied).all().every((b) => b.egitim)).toBe(true);
    await k.gonder();
    expect(k.giden('ozet').at(-1)).toMatchObject({ egitim: true, neden: 'belge', bakiyeler: expect.arrayContaining([[3, 99]]) });
    expect(k.panel.hatalar).toEqual([]);
  });

  it('gün silinip sonra bitirme, hepsini birden bitirmeyle aynı', async () => {
    const { bir, iki } = await ikiGun();
    await sil(bir);
    k.ilerle();
    await sil(iki);
    expect([k.satirlari(11, 3), k.bakiye(3)]).toEqual([[0], 100]);
    const { onizleme } = await bitir();
    // Sayımı düzelten silmeden sonra hiçbir ürün belirsiz değildir
    expect(onizleme.liste).toEqual([]);
    expect(k.bakiye(3)).toBe(100);
    expect(k.db.select().from(k.schema.stockMoves).all().find((m) => m.ref === '11')!.originalQty).toBe(8);
    expect(kutudakiGecisler().map((g) => g.neden)).toEqual(['gun_silindi', 'gun_silindi', 'deneme_bitti']);
    // Silinen günlerin kaydı durur
    expect(k.db.select().from(k.schema.auditLog).all().filter((x) => x.action === 'day.delete')).toHaveLength(2);
  });

  it('sayımları düzeltmeyen bir sürüm gün silmişse önceki sayımın ürünleri rafta sayılacaklarda', async () => {
    await ikiGun();
    // Sayımın altından bir satış hareketi eksilmiş
    const { stockMoves } = k.schema;
    k.db.delete(stockMoves).where(eq(stockMoves.id, k.db.select().from(stockMoves).all().find((m) => m.type === 'satis')!.id)).run();
    k.tx((t) => void t.run(sql`update stock_balances set qty = (select sum(qty) from stock_moves m where m.product_id = stock_balances.product_id)`));
    k.db.insert(k.schema.auditLog).values({ at: k.ilerle(), action: 'day.delete', severity: 'alarm', message: 'Örnek', data: {} } as typeof k.schema.auditLog.$inferInsert).run();
    expect((await onizle()).json).toMatchObject({ listeGorulmeli: true, liste: [{ productId: k.u[3], belirsiz: true }] });
  });

  describe('sayılmayanları sıfırlayan sayımın altındaki gün, sayım düzeltilmeden silinmiş', () => {
    /** 5'in hepsi satılmış, ikinci sayım bulmamış: adedi 0 olduğundan satırı yok. Satışlar silinince defterde 7 görünür */
    async function silinmis(o: { bolum?: number[] } = {}) {
      await k.gunAc();
      await k.fis(1, 'mal_kabul', [[3, 20], [4, 3], [5, 7]]);
      await k.say(11, [[3, 20], [4, 3], [5, 7]]);
      await k.gunKapat();
      k.ertesiGun();
      await k.gunAc();
      await k.satis([[5, 7], ...(o.bolum ? [[4, 3] as [number, number]] : [])]);
      await k.say(12, [[3, 20]], { sifirla: true, ...o });
      const iki = await k.gunKapat();
      k.db.delete(k.schema.stockMoves).where(and(eq(k.schema.stockMoves.type, 'satis'), inArray(k.schema.stockMoves.productId, [k.u[4]!, k.u[5]!]))).run();
      k.tx((t) => void t.run(sql`update stock_balances set qty = (select sum(qty) from stock_moves m where m.product_id = stock_balances.product_id)`));
      k.db.insert(k.schema.auditLog).values({ at: k.ilerle(), action: 'day.delete', severity: 'alarm', message: 'Örnek', data: { dayId: iki.id, date: iki.date, counts: { orders: 1 } } } as typeof k.schema.auditLog.$inferInsert).run();
      expect(k.bakiye(5)).toBe(7);
    }
    const listede = async () => (await onizle()).json.liste.filter((x) => x.belirsiz).map((x) => [x.name, x.once, x.sonra]).sort();

    it('sayımda satırı olmayan ürün de rafta sayılacaklarda; adedi değişmez', async () => {
      await silinmis();
      expect(await listede()).toEqual([['Ürün 3', 20, 20], ['Ürün 4', 0, 0], ['Ürün 5', 7, 7]]);
      const { sonuc } = await bitir();
      expect(sonuc.stok).toMatchObject({ degisen: 0, kontrol: expect.arrayContaining(['Ürün 5']) });
      expect([k.bakiye(5), k.satirlari(12, 5)]).toEqual([7, []]);
    });

    it('bölüm sayımının kapsamında olmayan ve sonradan sayılan ürün listelenmez', async () => {
      await silinmis({ bolum: [3, 5] });
      expect(await listede()).toEqual([['Ürün 3', 20, 20], ['Ürün 5', 7, 7]]);
      k.ertesiGun();
      await k.say(13, [[5, 0]], { bolum: [5] });
      expect(await listede()).toEqual([['Ürün 3', 20, 20]]);
    });

    it('başka bir gün silinirken de söylenir', async () => {
      await k.gunAc();
      await k.satis([[6, 1]]);
      const once = await k.gunKapat();
      k.ertesiGun();
      await silinmis();
      const r = await sil(once);
      expect(r.status).toBe(200);
      expect(r.json.stok!.kontrol).toContain('Ürün 5');
      expect(k.bakiye(5)).toBe(7);
    });
  });

  it('panele yazılamayan düzeltme sessiz kalmaz: ürünün adı yanıtta ve denetim kaydında, rafa bakılacak ürün olmasa da', async () => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 5], [4, 1]]);
    await k.satis([[3, 5]]);
    await k.say(11, [[4, 1]], { sifirla: true });
    const gun = await k.gunKapat();
    k.db.update(k.schema.products).set({ extSource: null, extId: null }).where(eq(k.schema.products.id, k.u[3]!)).run();
    const r = await sil(gun);
    const stok = { degisen: 0, kontrol: [], panelDisi: ['Ürün 3'] };
    expect([r.status, r.json.stok]).toEqual([200, stok]);
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([0, [-5]]);
    expect(k.db.select().from(k.schema.auditLog).all().find((x) => x.action === 'day.delete')!.data).toMatchObject({ stok });
    expect(kutudakiGecisler()).toEqual([]);
    // Bitirme bu satırı yeniden düzeltmez: haber yalnız gün silinirken verilir
    expect((await bitir()).onizleme.panelDisi).toEqual([]);
  });

  it('panel devri bilmeden ya da ayrıntı eksikken gün silinmez; denetim de aynı nedeni söyler', async () => {
    const { bir } = await ikiGun();
    k.db.update(k.schema.stockDocsApplied).set({ detail: null }).where(eq(k.schema.stockDocsApplied.panelDocId, 11)).run();
    await ret(() => sil(bir), 409, 'sayim_ayrintisi');
    k.panel.v = 3;
    k.panel.isaret++;
    await k.soru();
    await ret(() => sil(bir), 409, 'panel_eski');
    expect(await k.h.ok('patron', 'GET', `/cash/days/${bir.id}/delete`)).toMatchObject({ blockCode: 'panel_eski' });
    await k.profiliKur(STOKSUZ);
    await ret(() => sil(bir), 409, 'stok_kapali');
    await k.profiliKur(STOKLU);
  });
});

describe('yarım kalmış geçiş', () => {
  it('yalnız deneme günleri silinir; gerçek günün satışı, Z’si, müşterisi ve stoğu kalır, belgeler gerçek olur', async () => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    await k.say(11, [[3, 100]]);
    await k.gunKapat();
    k.ertesiGun();
    await k.h.ok('patron', 'PUT', '/admin/settings', { demoMode: false, okcProvider: 'kapali' });
    await k.gunAc();
    const gercek = await k.satis([[3, 2]]);
    const gun = await k.gunKapat();
    const once = k.goruntu();
    expect(once.business_days!.map((d) => d.training_day)).toEqual([1, 0]);
    // Pencerenin gün aralıkları önizlemeden: durumun söylediğiyle aynı alanlar
    const { finalizeOnly, realDays, trialDays, earlyRealDays, provenRealDays } = await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
    expect([finalizeOnly, realDays, trialDays.days]).toEqual([true, 1, 1]);
    expect((await onizle()).json.gunler).toEqual({ finalizeOnly, realDays, trialDays, earlyRealDays, provenRealDays });
    const { sonuc } = await bitir();
    expect(sonuc).toMatchObject({ finalized: true, deleted: null, purged: { days: 1, orders: 1 }, stok: { kalan: { sayim: 1, malKabul: 1 }, silinen: { satis: 1, gun: 1 } } });
    const sonra = k.goruntu();
    for (const [ad, kolon, deger] of [['orders', 'id', gercek.id], ['payments', 'order_id', gercek.id], ['order_items', 'order_id', gercek.id], ['business_days', 'id', gun.id]] as const) {
      expect(sonra[ad], ad).toEqual(once[ad]!.filter((r) => r[kolon] === deger));
      expect(sonra[ad]!.length).toBeGreaterThan(0);
    }
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([98, [0]]);
    expect(k.uygulanan(11)!.egitim).toBe(false);
    expect(kutudakiGecisler()).toMatchObject([{ neden: 'deneme_bitti', duzeltmeler: [[11, 3, 100, 0]] }]);
    await gonder();
    expect(k.giden('ozet').at(-1)).toMatchObject({ egitim: false, neden: 'belge', bakiyeler: expect.arrayContaining([[3, 98]]) });
  });

  it.each([
    ['kalan deneme gününün stok hareketi yok', true],
    ['silinecek deneme günü kalmadı', false],
  ])('sayımları düzeltmeyen bir sürüm gün silmişse, %s: önceki sayımın ürünü yine listelenir, görülmeden bitmez', async (_ad, hareketsizGun) => {
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 100]]);
    await k.satis([[3, 5]]);
    await k.say(11, [[3, 100]]);
    const bir = await k.gunKapat();
    k.ilerle();
    await k.h.ok('patron', 'POST', `/cash/days/${bir.id}/delete`, { confirmDate: bir.date });
    // Eski sürümün bıraktığı hâl: satış silinmiş, sayımın farkı eski, kayıtta düzeltme yazmıyor
    const { auditLog, stockBalances, stockMoves } = k.schema;
    k.db.update(stockMoves).set({ qty: 5, originalQty: null }).where(eq(stockMoves.ref, '11')).run();
    k.db.update(stockBalances).set({ qty: 105 }).where(eq(stockBalances.productId, k.u[3]!)).run();
    k.db.update(auditLog).set({ data: {} }).where(eq(auditLog.action, 'day.delete')).run();
    if (hareketsizGun) {
      k.ertesiGun();
      await k.gunAc();
      await k.satis([[10, 1]]);
      await k.gunKapat();
    }
    k.ertesiGun();
    await k.h.ok('patron', 'PUT', '/admin/settings', { demoMode: false, okcProvider: 'kapali' });
    await k.gunAc();
    await k.satis([[3, 2]]);
    await k.gunKapat();
    const o = (await onizle()).json;
    expect(o).toMatchObject({ listeGorulmeli: true, silinen: { gun: hareketsizGun ? 1 : 0 }, liste: [{ productId: k.u[3], once: 103, sonra: 103, neden: 'degismedi', belirsiz: true, rafaBak: true }] });
    await ret(() => bitirGovde({ parmak: o.parmak }), 409, 'liste_gorulmedi');
    const r = await bitirGovde({ parmak: o.parmak, gordum: true });
    expect([r.status, r.json.finalized, r.json.stok.kontrol, r.json.stok.degisen]).toEqual([200, true, ['Ürün 3'], 0]);
    expect([k.bakiye(3), k.satirlari(11, 3)]).toEqual([103, [5]]);
  });
});
