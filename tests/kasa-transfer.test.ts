import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MagazaStokUyarisiDTO, OrderDTO } from '@shared/types';
import { DEPO, DK, type StokluKasa, stokluKasa } from './stoklu-kasa';

/**
 * Satışta Mağaza stoğu uyarısı ve kasadan depo transferi (server/services/kasa-transfer.ts, server/sync/stok-transfer.ts;
 * docs/03-ENTEGRASYON.md §4l "Kasadan depo transferi"). Kafe kasası: tests/stok-kafe-kapi.test.ts
 */
let k: StokluKasa;
beforeAll(async () => {
  k = await stokluKasa();
  await k.gunAc();
  // Ürün 1: Mağaza 2, depo 5; ürün 3: Mağaza 1, depoda yok; ürün 4: Mağaza 10
  await k.fis(1, 'mal_kabul', [[1, 2], [3, 1], [4, 10]]);
  await k.fis(2, 'mal_kabul', [[1, 5]], { depo: DEPO });
}, 60_000);
afterAll(() => k?.cleanup());

const satisAc = async (urun: number, qty: number) => {
  const s = await k.h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return k.h.ok<OrderDTO>('kasa', 'POST', `/orders/${s.id}/items`, { items: [{ productId: k.u[urun]!, qty }] });
};
const bak = (o: OrderDTO, urun: number) => k.h.ok<MagazaStokUyarisiDTO>('kasa', 'GET', `/orders/${o.id}/stok-uyarisi?urun=${k.u[urun]}`);
const aktar = (o: OrderDTO, g: Record<string, unknown>, kim = 'kasa') => k.h.call<{ code?: string; tekrar?: boolean; kalan?: number }>(kim, 'POST', `/orders/${o.id}/depodan-aktar`, { urun: k.u[1]!, depo: DEPO, adet: 1, islem: randomUUID(), ...g });
const bekleyen = () => k.db.select().from(k.schema.outbox).all().filter((r) => r.target === 'lafmaliyet-stok-transfer' && r.sentAt === null);
const hareketler = (ref: string) => k.db.select().from(k.schema.stockMoves).all().filter((m) => m.ref === ref);
const MUDUR = '2468';
/** İnternet geri geldi: gönderici yoklamayı beklemeden dener */
const internetGeldi = async () => (await import('../server/lib/internet')).resetInternet();

describe('uyarı', () => {
  it('yeten üründe uyarı yok; yetmeyende eksik adet ve deposu; depoda da yoksa liste boş', async () => {
    expect(await bak(await satisAc(1, 2), 1)).toMatchObject({ durum: 'yeter' });
    expect(await bak(await satisAc(1, 4), 1)).toEqual({ durum: 'eksik', eksik: 2, magaza: 2, depolar: [{ id: DEPO, name: expect.any(String), qty: 5 }], aktarilir: true });
    expect(await bak(await satisAc(3, 2), 3)).toMatchObject({ durum: 'eksik', eksik: 1, magaza: 1, depolar: [], aktarilir: false });
  });

  it('hizmet satırında ve satışta olmayan üründe uyarı yok', async () => {
    const o = await satisAc(10, 3);
    expect(await bak(o, 10)).toMatchObject({ durum: 'yeter' });
    expect(await bak(o, 1)).toMatchObject({ durum: 'yeter' });
  });

  it('uyarı satışı durdurmaz: stokta olmayan ürün satılır', async () => {
    const o = await satisAc(3, 2);
    expect(await bak(o, 3)).toMatchObject({ durum: 'eksik' });
    await k.h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: k.h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id, amount: o.total });
    expect(k.bakiye(3)).toBe(-1);
  });
});

describe('transfer', () => {
  it('yetkili onayı ister; yetkisiz PIN ve onaysız istek hiçbir şey yazmaz', async () => {
    const o = await satisAc(1, 4);
    const once = [k.bakiye(1), k.depoda(1)];
    const r = await aktar(o, { adet: 2 });
    expect([r.status, r.json.code]).toEqual([403, 'approval_required']);
    expect((await aktar(o, { adet: 2, approverPin: '2222' })).status).toBe(403);
    expect([k.bakiye(1), k.depoda(1)]).toEqual(once);
    expect(bekleyen()).toEqual([]);
  });

  it('depodakinden çoğunu aktarmaz, kalan adedi söyler', async () => {
    const r = await aktar(await satisAc(1, 9), { adet: 6 }, 'mudur');
    expect([r.status, r.json.code, r.json.kalan]).toEqual([409, 'depo_yetmiyor', 5]);
    expect((await aktar(await satisAc(1, 9), { depo: 77 }, 'mudur')).json.code).toBe('transfer_kapali');
  });

  it('internet yokken de taşır; toplam değişmez, aynı işlem bir kez yazılır, panele tek belge olarak gider', async () => {
    k.panel.transferYaniti = () => 'ag';
    k.ilerle();
    const o = await satisAc(1, 4);
    const islem = randomUUID();
    const r = await aktar(o, { adet: 2, islem, approverPin: MUDUR });
    expect([r.status, r.json.tekrar]).toEqual([200, false]);
    expect([k.bakiye(1), k.depoda(1)]).toEqual([7, 3]);
    expect(await bak(o, 1)).toMatchObject({ durum: 'yeter' });
    expect(hareketler(`kasa:${islem}`).map((m) => [m.locationId, m.qty])).toEqual([[DEPO, -2], [null, 2]]);
    // Yanıtı kaybolan istek aynı numarayla yinelenir; onaysız da yanıtlanır, çünkü taşıma yapılmış
    expect((await aktar(o, { adet: 2, islem })).json.tekrar).toBe(true);
    expect([k.bakiye(1), k.depoda(1)]).toEqual([7, 3]);
    const kayit = k.db.select().from(k.schema.auditLog).all().filter((a) => a.action === 'stok.kasa_transfer');
    expect(kayit).toHaveLength(1);
    expect(kayit[0]).toMatchObject({ orderId: o.id, severity: 'uyari' });
    expect(kayit[0]!.approverId).toBeTruthy();
    expect(kayit[0]!.approverId).not.toBe(kayit[0]!.userId);

    // Panel belgeyi yazmış, yanıtı yolda kaybolmuştu: kayıt bekler, belge "kasada yok" sayılmaz
    await k.gonder();
    expect(bekleyen()).toHaveLength(1);
    const ilk = k.panel.transferler.get(islem)!;
    k.panel.arsiv.push({ id: ilk.belge, surum: 2, tur: 'transfer', durum: 'uygulandi', onaylandi: ilk.an, onaylayan: 'M', uygulandi: ilk.an, depo: DEPO, egitim: ilk.egitim, satirlar: [[1, null, null, 2]] });

    k.panel.transferYaniti = null;
    await internetGeldi();
    k.ilerle(60 * DK);
    await k.gonder();
    expect(bekleyen()).toEqual([]);
    expect(k.panel.hatalar).toEqual([]);
    expect(k.panel.transferler.size).toBe(1);
    expect(k.panel.transferler.get(islem)).toMatchObject({ sube: 'marina', depo: DEPO, satirlar: [[1, 2]], bakiyeler: [[1, 7]], depoBakiyeleri: [[DEPO, 1, 3]], isteyen: expect.any(String) });
    // Hareketler panelin belgesine bağlandı, belge uygulanmış sayılıyor: panelin listesinden gelse de ikinci kez taşınmaz
    expect(hareketler(String(ilk.belge))).toHaveLength(2);
    expect(k.uygulanan(ilk.belge)).toMatchObject({ kind: 'transfer', egitim: ilk.egitim });
    await k.liste({ id: ilk.belge, surum: 2, tur: 'transfer', durum: 'onaylandi', onaylandi: ilk.an, onaylayan: 'M', depo: DEPO, satirlar: [[1, null, 'KOD-1', 2]] });
    expect([k.bakiye(1), k.depoda(1)]).toEqual([7, 3]);
  });

  it('yetkili kendi onaylar: PIN sorulmaz; eski panelde (404) bekler, stok kasada doğrudur', async () => {
    k.panel.transferYaniti = () => new Response(null, { status: 404 });
    k.ilerle();
    const o = await satisAc(1, 5);
    expect((await aktar(o, { adet: 1 }, 'mudur')).status).toBe(200);
    await k.gonder();
    expect(bekleyen()).toHaveLength(1);
    expect(k.depoda(1)).toBe(2);
    const n = k.giden('transfer').length;
    await k.gonder();
    expect(k.giden('transfer')).toHaveLength(n);
    k.panel.transferYaniti = null;
    k.ilerle(61 * DK);
    await k.gonder();
    expect(bekleyen()).toEqual([]);
    expect(k.giden('transfer').at(-1)).toMatchObject({ isteyen: null });
  });

  it('deneme stok korunarak bitince gitmemiş transfer gerçek olur', async () => {
    const { bekleyenTransferleriGercekYap } = await import('../server/services/kasa-transfer');
    k.panel.transferYaniti = () => 'ag';
    k.ilerle();
    expect((await aktar(await satisAc(1, 6), { adet: 1 }, 'mudur')).status).toBe(200);
    await k.gonder();
    const egitim = () => (bekleyen()[0]!.payload as { govde: { egitim: boolean } }).govde.egitim;
    expect(egitim()).toBe(true);
    k.tx((t) => bekleyenTransferleriGercekYap(t));
    expect(egitim()).toBe(false);
    k.panel.transferYaniti = null;
    await internetGeldi();
    k.ilerle(60 * DK);
    await k.gonder();
    expect(k.giden('transfer').at(-1)).toMatchObject({ egitim: false });
    expect(bekleyen()).toEqual([]);
  });
});

describe('satış ekranı', () => {
  const s = readFileSync(new URL('../src/pages/order/perakende/PerakendeSatis.tsx', import.meta.url), 'utf8');
  it('stok uyarısı yalnız mağaza stoğu açık kasada sorulur ve ürün satışa girdikten sonra', () => {
    expect(s).toContain("const stokVar = useEk('magazaStok');");
    expect(s).toContain('if (!stokVar || !o) return;');
    expect(s.match(/await stokBak\(urunId, no\);\n\s+return true;/g)).toHaveLength(2);
    expect(s).toContain('withApproval((pin) => kimlikli(');
  });
});
