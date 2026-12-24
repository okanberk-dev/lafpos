import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ekAcik, ekranAcik, PROFIL_EK_ANAHTARLARI, PROFIL_EKRANLARI, profilEkKapaliMetni } from '@shared/profil-ekranlari';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import type { OrderDTO, StokHareketleriDTO, StokListesiDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';
import { stoguBosalt } from './stogu-bosalt';

/**
 * Mağaza kasasının stok defteri (KP-16a; server/services/stok.ts, server/routes/stok.ts): satışta düşme, iptalde, ödeme
 * iptalinde, yeniden açmada ve iadede geri alma satışla aynı işlemde; hasarlı iade stoğa dönmez; aynı satış iki kez düşmez;
 * hizmet düşmez; bakiye eksiye iner; Yönetim › Stok uçları (bakiye, arama, okuyucuyla tam kod, hareket geçmişi) yalnız
 * mağazada ve `stok.yonet` ile; "Denemeyi bitir" stok tablolarını temizler; panele istek gitmez. Kafe kasasının kilidi:
 * tests/stok-kafe-sabit.test.ts
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const STOKSUZ_KE = { ...PERAKENDE_KE, ozellikler: ['barkod', 'mobilpara'] } as const;
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['stok'] } as const;
const profil = (p: unknown) => p as SubeProfili;
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('kapı (saf)', () => {
  it('stok yalnız mağazada ve stok özelliği açıkken; kafede (profilsiz, varsayılan, Kenya kafesi) hiçbir zaman', () => {
    expect(PROFIL_EK_ANAHTARLARI).toEqual(['magazaUrun', 'magazaSatis', 'magazaStok', 'magazaIade', 'magazaEtiket']);
    expect(ekAcik('magazaStok', null)).toBe(false);
    expect(ekAcik('magazaStok', VARSAYILAN_PROFIL)).toBe(false);
    expect(ekAcik('magazaStok', profil(KAFE_KE))).toBe(false);
    expect(ekAcik('magazaStok', profil(STOKSUZ_KE))).toBe(false);
    expect(ekAcik('magazaStok', profil(PERAKENDE_KE))).toBe(true);
    // Ürün bilgileri özelliğe bağlı değil
    expect(ekAcik('magazaUrun', profil(STOKSUZ_KE))).toBe(true);
    expect(PROFIL_EKRANLARI['/yonetim/stok']).toEqual({ ek: 'magazaStok' });
    expect(ekranAcik('/yonetim/stok', null)).toBe(false);
    expect(ekranAcik('/yonetim/stok', VARSAYILAN_PROFIL)).toBe(false);
    expect(ekranAcik('/yonetim/stok', profil(STOKSUZ_KE))).toBe(false);
    expect(ekranAcik('/yonetim/stok', profil(PERAKENDE_KE))).toBe(true);
    expect(profilEkKapaliMetni('magazaStok')).toBe('Stok yalnız mağaza şubesinde kullanılır');
    expect(profilEkKapaliMetni('magazaStok', profil(STOKSUZ_KE))).toBe('Stok bu şubede açık değil');
    expect(profilEkKapaliMetni('magazaUrun', profil(STOKSUZ_KE))).toBe('Mağaza ürün bilgileri yalnız mağaza şubesinde kullanılır');
  });

  it('yönetim bölümü kafede yok (profilsiz de), mağazada stok.yonet ile', async () => {
    const { visibleSections } = await import('../src/components/admin/sections');
    const { ROLE_DEFAULTS, ALL_PERMISSIONS } = await import('@shared/permissions');
    const patron = (p: string) => ALL_PERMISSIONS.includes(p as never);
    const kasiyer = (p: string) => ROLE_DEFAULTS.kasiyer.includes(p as never);
    const mudur = (p: string) => ROLE_DEFAULTS.mudur.includes(p as never);
    expect(visibleSections(patron).map((s) => s.key)).not.toContain('stok');
    expect(visibleSections(patron, true, true, VARSAYILAN_PROFIL).map((s) => s.key)).not.toContain('stok');
    expect(visibleSections(patron, false, false, profil(STOKSUZ_KE)).map((s) => s.key)).not.toContain('stok');
    expect(visibleSections(patron, false, false, profil(PERAKENDE_KE)).map((s) => s.key)).toContain('stok');
    expect(visibleSections(mudur, false, false, profil(PERAKENDE_KE)).map((s) => s.key)).toContain('stok');
    expect(visibleSections(kasiyer, false, false, profil(PERAKENDE_KE)).map((s) => s.key)).not.toContain('stok');
  });

  it('satış ekranı stok adedi göstermez (kör sayım): satış ve adisyon ekranları stok ucunu okumaz', () => {
    // Kafenin tezgâh ve adisyon ekranları, mağazanın satış ekranı (satır penceresiyle). Dosya yoksa (yeniden adlandırıldı)
    // test düşer: denetim boşa dönmesin, liste güncellensin
    const ekranlar = [
      'src/pages/CounterSalePage.tsx',
      'src/pages/order/OrderPage.tsx',
      'src/pages/order/ProductPanel.tsx',
      'src/pages/order/CartPanel.tsx',
      'src/pages/order/perakende/PerakendeSatis.tsx',
      'src/pages/order/perakende/SatirPenceresi.tsx',
      'src/pages/order/perakende/satir.ts',
    ];
    for (const f of ekranlar) {
      expect(existsSync(new URL(`../${f}`, import.meta.url)), `${f} yok`).toBe(true);
      expect(src(f), f).not.toMatch(/\/stock|stockBalances|StokBakiye/);
    }
  });
});

describe('göç (drizzle/0033_stok_defteri.sql)', () => {
  it('yalnız ekleme: üç yeni tablo ve iki dizin', () => {
    const sql = src('drizzle/0033_stok_defteri.sql');
    const komutlar = sql
      .split('--> statement-breakpoint')
      .map((s) => s.trim().split('\n')[0]!.replace(/ \($/, ''));
    expect(komutlar).toEqual([
      'CREATE TABLE `stock_balances`',
      'CREATE TABLE `stock_docs_applied`',
      'CREATE TABLE `stock_moves`',
      'CREATE INDEX `stock_moves_product_at_idx` ON `stock_moves` (`product_id`,`at`);',
      'CREATE INDEX `stock_moves_ref_idx` ON `stock_moves` (`ref`);',
    ]);
    expect(sql).not.toMatch(/(^|;|breakpoint)\s*(DROP|ALTER|UPDATE|DELETE|INSERT)\b/im);
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

const hareketler = () => client.db.select().from(client.schema.stockMoves).all();
const bakiyeler = () => Object.fromEntries(client.db.select().from(client.schema.stockBalances).all().map((b) => [b.productId, b.qty]));
const tur = (kind: string) => h.boot.paymentMethods.find((m) => m.kind === kind)!;

describe('mağaza kasasında (Kenya, stok açık)', () => {
  const ids = { nevresim: '', havlu: '', servis: '', kat: '' };
  async function profiliKur(p: unknown) {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  }
  async function satis(kalemler: [string, number][], opts: { ode?: boolean; requestId?: string } = {}) {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([productId, qty]) => ({ productId, qty })) });
    if (opts.ode !== false) await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: k.total, ...(opts.requestId ? { requestId: opts.requestId } : {}) });
    return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
  }
  const siparisinHareketleri = (orderId: string) =>
    hareketler()
      .filter((m) => m.ref === orderId)
      .map((m) => [m.productId === ids.nevresim ? 'nevresim' : m.productId === ids.havlu ? 'havlu' : m.productId, m.type, m.qty]);
  const bakiye = (id: string) => bakiyeler()[id] ?? 0;

  beforeAll(async () => {
    // Stok özelliği kapalı mağaza: uç "açık değil" der
    await profiliKur(STOKSUZ_KE);
    const r = await h.call<{ code: string; error: string }>('patron', 'GET', '/stock');
    expect(r.status).toBe(403);
    expect(r.json.error).toBe('Stok bu şubede açık değil');
    await profiliKur(PERAKENDE_KE);
    ids.kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej 200x220', price: 500000, barcode: '6001234567890', sku: 'NV-BEJ-200' });
    ids.havlu = await yeni({ name: 'Havlu Gri 70x140', price: 120000, barcode: '6001234567906', sku: 'HV-GRI-70' });
    ids.servis = (await h.acilis<{ products: { id: string; name: string; isService: boolean }[] }>('patron')).products.find((p) => p.isService && p.name === 'Etkinlik ücreti')?.id ?? '';
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    fetchSpy.mockClear();
  });

  it('satış kapanınca düşer (aynı işlem; hizmet düşmez; bakiye eksiye iner); açık adisyon ve iptal kalem düşmez', async () => {
    const once = Date.now();
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, {
      items: [{ productId: ids.nevresim, qty: 3 }, { productId: ids.havlu, qty: 2 }, ...(ids.servis ? [{ productId: ids.servis, qty: 1 }] : [])],
    });
    // Yanlış giriş iptal edilir: hiç düşmemiştir
    const havlu = k.items.find((i) => i.productId === ids.havlu)!;
    const sonra = await h.ok<OrderDTO>('mudur', 'POST', `/orders/${o.id}/items/${havlu.id}/void`, { qty: 1, reason: 'Yanlış' });
    // Parça ödeme: adisyon açık, stok yerinde
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: 100000 });
    expect(siparisinHareketleri(o.id)).toEqual([]);
    const ode = await h.ok<{ closed: boolean }>('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('kart').id, amount: sonra.total - 100000, requestId: 'stok-odeme-1' });
    expect(ode.closed).toBe(true);
    expect(siparisinHareketleri(o.id)).toEqual([
      ['nevresim', 'satis', -3],
      ['havlu', 'satis', -1],
    ]);
    expect(bakiye(ids.nevresim)).toBe(-3);
    expect(bakiye(ids.havlu)).toBe(-1);
    for (const m of hareketler()) {
      expect(m.at).toBeGreaterThanOrEqual(once);
      expect(m.at).toBeLessThanOrEqual(Date.now());
      expect(m.effectiveAt).toBeNull();
    }
    // Aynı ödeme isteği yeniden: ikinci kez düşmez
    await h.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('kart').id, amount: sonra.total - 100000, requestId: 'stok-odeme-1' });
    // Eşitleme yinelenirse de fark sıfır
    const { stokSiparis } = await import('../server/services/stok');
    const { Effects } = await import('../server/lib/effects');
    client.tx((t) => stokSiparis(t, new Effects(), o.id, 'satis', null));
    expect(siparisinHareketleri(o.id)).toHaveLength(2);
    expect(bakiye(ids.nevresim)).toBe(-3);
  });

  it('stok yazılamazsa satış da kapanmaz (tek işlem)', async () => {
    const o = await satis([[ids.havlu, 1]], { ode: false });
    const { sql } = await import('drizzle-orm');
    client.db.run(sql.raw("CREATE TRIGGER stok_bozuk BEFORE INSERT ON stock_moves BEGIN SELECT RAISE(ABORT, 'stok bozuk'); END"));
    try {
      const r = await h.call('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: o.total });
      expect(r.status).toBe(500);
    } finally {
      client.db.run(sql.raw('DROP TRIGGER stok_bozuk'));
    }
    const sonra = await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
    expect(sonra.status).toBe('acik');
    expect(sonra.payments).toEqual([]);
    expect(siparisinHareketleri(o.id)).toEqual([]);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: o.total });
    expect(siparisinHareketleri(o.id)).toEqual([['havlu', 'satis', -1]]);
  });

  it('kalem iadesi (kısmi ve tam) "iade" olarak geri getirir; hasarlı iade stoğa dönmez ve denetime yazılır', async () => {
    const b0 = { n: bakiye(ids.nevresim), h: bakiye(ids.havlu) };
    const o = await satis([
      [ids.nevresim, 2],
      [ids.havlu, 3],
    ]);
    const nev = o.items.find((i) => i.productId === ids.nevresim)!;
    const hav = o.items.find((i) => i.productId === ids.havlu)!;
    await h.ok('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: nev.id, qty: 1 }], reason: 'Beğenmedi' });
    expect(siparisinHareketleri(o.id)).toEqual([
      ['nevresim', 'satis', -2],
      ['havlu', 'satis', -3],
      ['nevresim', 'iade', 1],
    ]);
    const r = await h.ok<{ order: OrderDTO }>('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: [{ itemId: hav.id, qty: 2, damaged: true }], reason: 'Yırtık' });
    expect(r.order.status).toBe('kapali');
    expect(siparisinHareketleri(o.id).slice(3)).toEqual([
      ['havlu', 'iade', 2],
      ['havlu', 'iade_hasarli', -2],
    ]);
    expect(bakiye(ids.nevresim)).toBe(b0.n - 1);
    expect(bakiye(ids.havlu)).toBe(b0.h - 3);
    const log = await h.ok<{ action: string; orderId: string | null; message: string }[]>('patron', 'GET', '/admin/audit?limit=50');
    expect(log.find((l) => l.action === 'stok.hasarli_iade' && l.orderId === o.id)?.message).toMatch(/2× Havlu Gri 70x140 hasarlı iade edildi: stoğa dönmedi/);
    // Kalanın tam iadesi: sipariş iptal, stok satılabilir iadeyle döner
    const kalan = (await h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`)).items.filter((i) => !i.voided);
    const tam = await h.ok<{ order: OrderDTO }>('mudur', 'POST', `/orders/${o.id}/refund-items`, { items: kalan.map((i) => ({ itemId: i.id, qty: i.qty })), reason: 'Vazgeçti' });
    expect(tam.order.status).toBe('iptal');
    expect(siparisinHareketleri(o.id).slice(5)).toEqual([
      ['nevresim', 'iade', 1],
      ['havlu', 'iade', 1],
    ]);
    expect(bakiye(ids.nevresim)).toBe(b0.n);
    expect(bakiye(ids.havlu)).toBe(b0.h - 2);
  });

  it('ödeme iptali ve yeniden açma geri getirir, yeniden kapanış yeniden düşürür; kapanmış siparişi iptal tek hareket', async () => {
    const b0 = bakiye(ids.nevresim);
    const o = await satis([[ids.nevresim, 2]]);
    await h.ok('mudur', 'POST', `/orders/${o.id}/payments/${o.payments[0]!.id}/refund`, { reason: 'Yanlış tür' });
    expect(bakiye(ids.nevresim)).toBe(b0);
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('kart').id, amount: o.total });
    await h.ok('mudur', 'POST', `/orders/${o.id}/reopen`, { reason: 'Düzeltme' });
    expect(bakiye(ids.nevresim)).toBe(b0);
    const ek = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: ids.nevresim, qty: 1 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: tur('nakit').id, amount: ek.total - ek.paid });
    expect(bakiye(ids.nevresim)).toBe(b0 - 3);
    expect(siparisinHareketleri(o.id)).toEqual([
      ['nevresim', 'satis', -2],
      ['nevresim', 'iptal', 2],
      ['nevresim', 'satis', -2],
      ['nevresim', 'iptal', 2],
      ['nevresim', 'satis', -3],
    ]);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel-closed`, { reason: 'Müşteri vazgeçti' });
    expect(siparisinHareketleri(o.id).slice(5)).toEqual([['nevresim', 'iptal', 3]]);
    expect(bakiye(ids.nevresim)).toBe(b0);
  });

  it('ikram (ödenmeden kapanan) mal çıkışıdır: düşer', async () => {
    const b0 = bakiye(ids.havlu);
    const o = await satis([[ids.havlu, 1]], { ode: false });
    await h.ok('mudur', 'POST', `/orders/${o.id}/comp`, { kind: 'ikram', reason: 'Tadım' });
    expect(siparisinHareketleri(o.id)).toEqual([['havlu', 'satis', -1]]);
    expect(bakiye(ids.havlu)).toBe(b0 - 1);
  });

  it('bakiye her an hareketlerin toplamı', () => {
    const toplam = new Map<string, number>();
    for (const m of hareketler()) toplam.set(m.productId, (toplam.get(m.productId) ?? 0) + m.qty);
    expect(bakiyeler()).toEqual(Object.fromEntries(toplam));
  });

  it('Yönetim › Stok uçları: stok.yonet (kasiyer 403), liste, arama, okuyucuyla tam kod, hareket geçmişi sayfalı', async () => {
    const yasak = await h.call<{ code: string }>('kasa', 'GET', '/stock');
    expect(yasak.status).toBe(403);
    expect(yasak.json.code).toBe('forbidden');
    const liste = await h.ok<StokListesiDTO>('mudur', 'GET', '/stock');
    expect(liste.toplam).toBeGreaterThan(2);
    // İlk sayfa 50 ürün, adla sıralı (kurulumun kafe menüsü de listede)
    expect(liste.satirlar.length).toBe(Math.min(50, liste.toplam));
    const nev = (await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=nevresim')).satirlar[0]!;
    expect(nev).toMatchObject({ name: 'Nevresim takımı Bej 200x220', barcode: '6001234567890', sku: 'NV-BEJ-200', qty: bakiye(ids.nevresim), tracked: true, onSale: true });
    // Hizmet listede yok
    if (ids.servis) expect(liste.satirlar.some((s) => s.productId === ids.servis)).toBe(false);
    // Hareketi olmayan ürün 0 ve izlenmiyor
    expect(liste.satirlar.find((s) => s.productId !== ids.nevresim && s.productId !== ids.havlu)).toMatchObject({ qty: 0, tracked: false });
    // Ad, stok kodu (küçük harfle) ve barkod parçasıyla arama
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=havlu')).satirlar.map((s) => s.productId)).toEqual([ids.havlu]);
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=nv-bej')).satirlar.map((s) => s.productId)).toEqual([ids.nevresim]);
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=600123456')).toplam).toBe(2);
    // Okuyucu tam barkodu ya da stok kodunu yazar: tek ürün
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=6001234567906')).tam?.productId).toBe(ids.havlu);
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=hv-gri-70')).tam?.productId).toBe(ids.havlu);
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=havlu')).tam).toBeNull();
    // LIKE'ın özel karakterleri düz aranır
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=%25')).toplam).toBe(0);
    // Geçmiş: en yeni üstte, sipariş numarası ve kişi
    const g = await h.ok<StokHareketleriDTO>('patron', 'GET', `/stock/${ids.nevresim}/moves`);
    expect(g.urun.productId).toBe(ids.nevresim);
    const tum = hareketler().filter((m) => m.productId === ids.nevresim);
    expect(g.hareketler.map((m) => m.id)).toEqual(tum.map((m) => m.id).reverse());
    expect(g.hareketler.every((m) => m.orderNo != null && m.ref === null)).toBe(true);
    expect(g.hareketler.at(-1)).toMatchObject({ type: 'satis', qty: -3, userName: 'Kasa' });
    expect(g.devami).toBeNull();
    expect((await h.call('patron', 'GET', '/stock/yok/moves')).status).toBe(404);
  });

  it('hareket geçmişi 50’lik sayfalarla', async () => {
    // Bir satış, sonra 26 kez yeniden açma (iptal +1) ve kapanış (satış −1)
    const o = await satis([[ids.havlu, 1]]);
    for (let i = 0; i < 26; i++) {
      await h.ok('mudur', 'POST', `/orders/${o.id}/reopen`, { reason: 'Sayfa denemesi' });
      await h.ok('kasa', 'POST', `/orders/${o.id}/close`);
    }
    const n = hareketler().filter((m) => m.productId === ids.havlu).length;
    expect(n).toBeGreaterThan(50);
    const s1 = await h.ok<StokHareketleriDTO>('patron', 'GET', `/stock/${ids.havlu}/moves`);
    expect(s1.hareketler).toHaveLength(50);
    expect(s1.devami).toBe(s1.hareketler.at(-1)!.id);
    const s2 = await h.ok<StokHareketleriDTO>('patron', 'GET', `/stock/${ids.havlu}/moves?once=${s1.devami}`);
    expect(s2.hareketler).toHaveLength(n - 50);
    expect(s2.devami).toBeNull();
    expect(new Set([...s1.hareketler, ...s2.hareketler].map((m) => m.id)).size).toBe(n);
  });

  it('stok hareketi olan ürün silinmez, gizlenir', async () => {
    const r = await h.ok<{ deleted: boolean }>('patron', 'DELETE', `/admin/products/${ids.nevresim}`);
    expect(r.deleted).toBe(false);
    expect((await h.ok<StokListesiDTO>('mudur', 'GET', '/stock?q=nevresim')).satirlar[0]).toMatchObject({ productId: ids.nevresim, onSale: false });
  });

  it('silinen deneme siparişlerinin hareketleri gider, bakiye kalanlardan yeniden hesaplanır', async () => {
    const { sayimlariYenidenKur } = await import('../server/services/stok-yeniden-kur');
    const o = await satis([[ids.havlu, 4]]);
    const once = bakiye(ids.havlu);
    expect(client.tx((t) => sayimlariYenidenKur(t, [o.id]))?.silinenHareket).toBe(1);
    expect(bakiye(ids.havlu)).toBe(once + 4);
    expect(siparisinHareketleri(o.id)).toEqual([]);
  });

  it('panele hiçbir istek gitmedi (stok çekimi KP-16b)', () => {
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('denemenin stok silmesi stok tablolarını temizler', async () => {
    expect(hareketler().length).toBeGreaterThan(0);
    client.db.insert(client.schema.stockDocsApplied).values({ panelDocId: 7, kind: 'sayim', isaret: 1, appliedAt: Date.now() }).run();
    const x = await h.ok<{ summary: { expectedCash: number } | null }>('patron', 'GET', '/cash/day');
    await h.ok('patron', 'POST', '/cash/day/close', { countedCash: x.summary?.expectedCash ?? 0 });
    // Pencere önce söyler: hareketi ya da bakiyesi olan ürünler ve hareketler
    const { db, schema } = await import('../server/db/client');
    const kayitlar = db.select().from(schema.stockMoves).all();
    const urunler = new Set([...kayitlar.map((x) => x.productId), ...db.select().from(schema.stockBalances).all().filter((x) => x.qty !== 0).map((x) => x.productId)]);
    expect(urunler.size).toBeGreaterThan(0);
    expect((await h.ok<{ counts: Record<string, number> }>('patron', 'GET', '/admin/deneme')).counts).toMatchObject({ stockProducts: urunler.size, stockMovements: kayitlar.length });
    // Kasa, mağazanın stoğunu silecek bitirmeyi reddeder (tests/deneme-stok-bekcisi.test.ts); silmenin stok adımları doğrudan
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code]).toEqual([409, 'stok_korunuyor']);
    await stoguBosalt();
    expect(hareketler()).toEqual([]);
    expect(bakiyeler()).toEqual({});
    expect(client.db.select().from(client.schema.stockDocsApplied).all()).toEqual([]);
  });
});
