import { and, eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EtiketEkraniDTO, EtiketIsiDTO, EtiketOnizlemeDTO, RafListesiDTO, RafSayilariDTO } from '@shared/etiket-ekrani';
import type { EtiketTuru } from '@shared/etiket';
import { uyariCevirisi } from '@shared/sunucu-metni';
import type { SanalYaziciAyari } from '../server/lib/etiket-kopru';
import { type Harness, PINS, startApp } from './harness';

/**
 * Raftaki etiketler (`label_prints`; server/services/etiket-raf.ts): temel, yazıcıya giden etiketin satırı, üç liste, "Alttaki
 * etiket duruyor", panelin göndermediği eski fiyat, yazıcının belleğinden silinen etiket, silinen ürün ve deneme bitince kalması.
 * Yazıcı deneme yazıcısıdır
 */

const MAGAZA = {
  v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en',
  vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod', 'mobilpara', 'iade', 'etiket'],
};

let h: Harness;
let vt: typeof import('../server/db/client');
let kopru: typeof import('../server/lib/etiket-kopru');
let yazici: typeof import('../server/services/etiket-yazici');
let isModulu: typeof import('../server/services/etiket-is');
let raf: typeof import('../server/services/etiket-raf');
let sanal: InstanceType<typeof kopru.SanalYazici> | null = null;

const U = () => vt.schema.products;
const L = () => vt.schema.labelPrints;
const urun = (id: string, o: Partial<typeof vt.schema.products.$inferInsert> = {}) =>
  vt.db.insert(U()).values({ id, categoryId: vt.db.select().from(vt.schema.categories).all()[0]!.id, name: `Urun ${id}`, price: 100_000, ...o, updatedAt: Date.now() }).run();
const degistir = (id: string, o: Partial<typeof vt.schema.products.$inferInsert>) => vt.db.update(U()).set(o).where(eq(U().id, id)).run();
const temeli = () => vt.db.select().from(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.temel')).get();
const satirlar = () => vt.db.select().from(L()).all();
const kayit = (id: string, tur: EtiketTuru = 'urun') => {
  const k = vt.db.select().from(L()).where(and(eq(L().productId, id), eq(L().tur, tur))).get();
  return k && { fiyat: k.price, eski: k.oldPrice, kaynak: k.oldSource, kopya: k.copies };
};
const SAAT = 3_600_000;
/** Ürünün rafındaki ürün etiketi: AsilPOS'tan basılmış, `saat` saattir orada */
const rafta = (id: string, saat: number) => vt.db.update(L()).set({ copies: 2, at: Date.now() - saat * SAAT }).where(and(eq(L().productId, id), eq(L().tur, 'urun'))).run();
const basildi = (id: string, tur: EtiketTuru = 'urun') => vt.db.select().from(L()).where(and(eq(L().productId, id), eq(L().tur, tur))).get()!.at;
const no = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let sira = 0;
const ekran = () => h.ok<EtiketEkraniDTO>('kasa', 'GET', '/etiket');
const bilgi = async (id: string) => (await h.ok<EtiketOnizlemeDTO>('kasa', 'POST', '/etiket/onizleme', { productIds: [id] })).etiketler[0]!;
/** `indirim`: kasanın bildirdiği eski fiyatla indirim etiketi */
const basla = async (...istek: [id: string, kopya: number, tur?: EtiketTuru][]) => {
  const satir = await Promise.all(istek.map(async ([productId, kopya, tur]) => {
    const u = (await bilgi(productId)).urun!;
    return { productId, kopya, fiyat: u.fiyat, eski: tur === 'indirim' ? u.eski : null };
  }));
  return h.ok<EtiketIsiDTO>('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: (await ekran()).ayar.surum, satirlar: satir });
};
const olsun = (o: Partial<EtiketIsiDTO>) =>
  vi.waitFor(async () => {
    const is = (await ekran()).is!;
    expect(is).toMatchObject(o);
    return is;
  }, { timeout: 4000, interval: 5 });
const bas = async (...istek: Parameters<typeof basla>) => {
  await basla(...istek);
  return olsun({ asama: 'bitti' });
};
const liste = async (ad: 'degisen' | 'rafta' | 'biten') => (await h.ok<RafListesiDTO>('kasa', 'GET', `/etiket/raf/urunler?liste=${ad}`)).satirlar;
const idler = async (ad: 'degisen' | 'rafta' | 'biten') => (await liste(ad)).map((s) => s.productId);
const sayilar = () => h.ok<RafSayilariDTO>('kasa', 'GET', '/etiket/raf');
const kapat = (...productIds: string[]) => h.call<{ kapanan: string[]; code?: string }>('kasa', 'POST', '/etiket/raf/kapat', { productIds });

async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
  for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
}
function kur(o: SanalYaziciAyari = {}) {
  sanal = new kopru.SanalYazici(o);
  yazici.etiketKoprusunuKur(sanal);
  yazici.etiketKoprusuAyarla();
  return sanal;
}

beforeAll(async () => {
  h = await startApp();
  vt = await import('../server/db/client');
  kopru = await import('../server/lib/etiket-kopru');
  yazici = await import('../server/services/etiket-yazici');
  isModulu = await import('../server/services/etiket-is');
  raf = await import('../server/services/etiket-raf');
  Object.assign(isModulu.SURELER, { bekleme: 20, yayin: 0, kimlik: 10, tutulan: 10, hiz: 5, cikti: 15, ilk: 40, izleme: 120, duran: 250 });
});
afterEach(async () => {
  if (!sanal) return;
  sanal.stop();
  sanal = null;
  await vi.waitFor(async () => expect((await ekran()).is?.asama ?? 'bitti').not.toMatch(/suruyor|bekliyor/));
});
afterAll(() => {
  yazici.etiketKoprusunuKur(null);
  h.cleanup();
});

describe('kafede', () => {
  it('uçlar 403, temel yazılmaz, tablo boş', async () => {
    for (const [m, yol] of [['GET', '/etiket/raf'], ['GET', '/etiket/raf/urunler?liste=degisen'], ['POST', '/etiket/raf/kapat']])
      for (const kim of ['patron', 'kasa']) expect(await h.call(kim, m!, yol!, m === 'GET' ? undefined : { productIds: ['x'] }), yol).toMatchObject({ status: 403, json: { code: 'profil_kapali' } });
    expect(raf.etiketTemeli()).toBe(0);
    // Menü değişince de
    const { bus } = await import('../server/lib/events');
    bus.publish({ topic: 'menu', kind: 'menu.synced' });
    expect(satirlar()).toEqual([]);
    expect(temeli()).toBeUndefined();
  });
});

describe('göç', () => {
  it('eski sürümün veritabanında yalnız yeni tablo eklenir, öbür satırlar aynı; ikinci açılış bir şey yapmaz', () => {
    const adlar = () => vt.db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`).map((x) => x.name);
    const dokum = () => Object.fromEntries(adlar().filter((x) => x !== 'label_prints' && x !== '__drizzle_migrations').map((x) => [x, vt.db.all(sql`select * from ${sql.identifier(x)}`)]));
    const gocler = () => vt.db.all<{ id: number; created_at: number }>(sql`select id, created_at from __drizzle_migrations order by created_at`);
    const [hepsi, once] = [gocler(), dokum()];
    // Önceki sürümün veritabanı: tablo yok, son göç bilinmiyor
    vt.db.run(sql`drop table label_prints`);
    vt.db.run(sql`delete from __drizzle_migrations where created_at = ${hepsi.at(-1)!.created_at}`);
    expect(adlar()).not.toContain('label_prints');
    vt.runMigrations();
    expect(adlar()).toContain('label_prints');
    expect(dokum()).toEqual(once);
    expect(gocler()).toHaveLength(hepsi.length);
    vt.runMigrations();
    expect(gocler()).toHaveLength(hepsi.length);
    expect(satirlar()).toEqual([]);
  });
});

describe('mağaza', () => {
  it('ürün yokken temel yazılmaz (kafenin örnek menüsü sayılmaz); ilk ürünler gelince yazılır', async () => {
    await profiliKur(MAGAZA);
    expect(temeli()).toBeUndefined();
    expect(satirlar()).toEqual([]);
    urun('a');
    urun('b', { price: 80_000, listPrice: 100_000 });
    urun('sifir', { price: 0 });
    urun('gizli', { hidden: true });
    urun('kalkan', { extRemovedAt: 1 });
    urun('hizmet', { isService: true });
    urun('tukendi', { active: false });
    const { bus } = await import('../server/lib/events');
    bus.publish({ topic: 'menu', kind: 'menu.synced' });
    expect(satirlar().map((s) => [s.productId, s.tur, s.price, s.oldPrice, s.oldSource, s.copies, s.userId]).sort()).toEqual([
      ['a', 'urun', 100_000, null, null, 0, null],
      ['b', 'urun', 80_000, null, null, 0, null],
      ['tukendi', 'urun', 100_000, null, null, 0, null],
    ]);
    expect(temeli()?.value).toMatchObject({ urun: 3 });
  });

  it('temel bir kez yazılır: sonra gelen ürünün satırı yok, değişen fiyat temeli değiştirmez', async () => {
    const once = satirlar();
    urun('yeni');
    degistir('a', { price: 90_000 });
    expect(raf.etiketTemeli()).toBe(0);
    await profiliKur({ ...MAGAZA, sektor: 'giyim' });
    expect(satirlar()).toEqual(once);
    // Hiç basılmamış ürün listelenmez, fiyatı değişen listelenir
    degistir('yeni', { price: 50_000 });
    expect(await idler('degisen')).toEqual(['a']);
    expect(await sayilar()).toEqual({ degisen: 1, rafta: 0, biten: 0 });
  });

  it('etiket basımı sonradan açılan mağazada temel, açıldığı andaki fiyatla yazılır', async () => {
    await profiliKur({ ...MAGAZA, ozellikler: ['barkod'] });
    vt.db.delete(L()).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.temel')).run();
    degistir('a', { price: 88_000 });
    expect(raf.etiketTemeli()).toBe(0);
    await profiliKur(MAGAZA);
    expect(kayit('a')).toEqual({ fiyat: 88_000, eski: null, kaynak: null, kopya: 0 });
    expect(temeli()?.value).toMatchObject({ urun: 4 });
    degistir('a', { price: 90_000 });
  });

  it('temel yazılamazsa kasa yine açılır: hata kayda düşer, sonraki açılışta yeniden denenir', () => {
    vt.db.delete(L()).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.temel')).run();
    const konsol = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const islem = vi.spyOn(vt.db, 'transaction').mockImplementationOnce(() => {
      throw new Error('disk dolu');
    });
    expect(raf.etiketTemeli()).toBe(0);
    expect(konsol).toHaveBeenCalledWith('[etiket] raf temeli yazılamadı:', 'disk dolu');
    for (const s of [konsol, islem]) s.mockRestore();
    expect(vt.db.select().from(vt.schema.errorLog).where(eq(vt.schema.errorLog.yer, 'raftaki etiketlerin temeli')).all()).toMatchObject([{ kaynak: 'sunucu', ileti: 'Error: disk dolu' }]);
    expect([satirlar(), temeli()]).toEqual([[], undefined]);
    expect(raf.etiketTemeli()).toBe(4);
    expect(temeli()?.value).toMatchObject({ urun: 4 });
  });

  it('temelden önce basılmış etiketin satırı ezilmez', () => {
    vt.db.delete(L()).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.temel')).run();
    vt.db.insert(L()).values({ productId: 'a', tur: 'urun', price: 95_000, copies: 4, userId: 'x', at: 1 }).run();
    expect(raf.etiketTemeli()).toBe(3);
    expect(kayit('a')).toEqual({ fiyat: 95_000, eski: null, kaynak: null, kopya: 4 });
    expect(kayit('yeni')).toMatchObject({ fiyat: 50_000, kopya: 0 });
  });

  describe('listeler ve satırlar', () => {
    beforeEach(() => {
      vt.db.delete(L()).run();
      vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, raf.RAF_KALAN_KEY)).run();
      for (const id of ['a', 'b', 'yeni', 'tukendi']) degistir(id, { price: 100_000, listPrice: null, hidden: false, extRemovedAt: null });
      vt.db.insert(L()).values(['a', 'b'].map((productId) => ({ productId, tur: 'urun' as const, price: 100_000, copies: 0, at: 1 }))).run();
      kur();
    });

    it('indirim başlar, fiyat değişir, biter, eskisine döner', async () => {
      await bas(['a', 2]);
      expect(kayit('a')).toEqual({ fiyat: 100_000, eski: null, kaynak: null, kopya: 2 });
      expect(vt.db.select().from(L()).where(eq(L().productId, 'a')).get()!.userId).toBeTruthy();

      // Başladı
      degistir('a', { price: 80_000, listPrice: 100_000 });
      expect(await liste('degisen')).toMatchObject([{ productId: 'a', fiyat: 80_000, eski: { kaynak: 'panel', tutar: 100_000 }, kopya: 2, raftaki: { fiyat: 100_000, eski: null } }]);
      await bas(['a', 3, 'indirim']);
      expect(kayit('a', 'indirim')).toEqual({ fiyat: 80_000, eski: 100_000, kaynak: 'panel', kopya: 3 });
      expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 2 });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 0 });
      expect(await liste('rafta')).toMatchObject([{ productId: 'a', kopya: 3, raftaki: { fiyat: 80_000, eski: 100_000 } }]);

      // İndirimli fiyat değişti: indirim etiketi yanlış
      degistir('a', { price: 70_000 });
      expect(await liste('degisen')).toMatchObject([{ productId: 'a', kopya: 3, raftaki: { fiyat: 80_000, eski: 100_000 } }]);
      await bas(['a', 3, 'indirim']);
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 0 });

      // Bitti, fiyat eskisine döndü: alttaki etiket durur
      degistir('a', { price: 100_000, listPrice: null });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 1 });
      expect(await liste('biten')).toMatchObject([{ productId: 'a', fiyat: 100_000, kopya: 3, alttaki: true, eski: null }]);
      await bas(['a', 3]);
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
      expect(kayit('a')).toEqual({ fiyat: 100_000, eski: null, kaynak: null, kopya: 3 });
      expect(kayit('a', 'indirim')).toBeUndefined();
    });

    it('alttaki etiket duruyor: satır kapanır, hiçbir şey basılmaz, denetime yazılır; fiyatı eskiyse ve indirim sürüyorsa kapanmaz', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      degistir('b', { price: 80_000, listPrice: 100_000 });
      await bas(['a', 1, 'indirim'], ['b', 1, 'indirim']);
      expect(await kapat('a')).toMatchObject({ status: 409, json: { code: 'raf_kapanmaz' } });
      degistir('a', { price: 100_000, listPrice: null });
      degistir('b', { price: 130_000, listPrice: null });
      expect((await liste('biten')).map((s) => [s.productId, s.alttaki])).toEqual([['a', true], ['b', false]]);
      const oncekiIs = (await ekran()).is!.id;
      expect(await kapat('a', 'b', 'yok')).toMatchObject({ status: 200, json: { kapanan: ['a'] } });
      expect(await idler('biten')).toEqual(['b']);
      expect(kayit('a')).toMatchObject({ fiyat: 100_000 });
      expect((await ekran()).is!.id).toBe(oncekiIs);
      const [denetim] = vt.db.select().from(vt.schema.auditLog).where(eq(vt.schema.auditLog.action, 'etiket.raf')).all();
      expect(denetim).toMatchObject({ entity: 'etiket', message: 'İndirimi biten 1 üründe alttaki etiket duruyor, yeniden basılmadı: Urun a', data: { urunler: ['a'] } });
      expect(denetim!.userId).toBeTruthy();
      expect(uyariCevirisi('en', denetim!.message)).toBe('The sale ended on 1 product and the old label is still underneath, nothing was printed: Urun a');
    });

    it('indirim sürerken alınan temelde alttaki etiketin fiyatı bilinmez: "alttaki etiket duruyor" sunulmaz, sunucu da kapatmaz', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      vt.db.update(L()).set({ price: 80_000 }).where(eq(L().productId, 'a')).run();
      await bas(['a', 2, 'indirim']);
      // İndirimli fiyat kalıcı oldu
      degistir('a', { listPrice: null });
      expect(await liste('biten')).toMatchObject([{ productId: 'a', alttaki: false }]);
      expect(await kapat('a')).toMatchObject({ status: 409, json: { code: 'raf_kapanmaz' } });
      expect(kayit('a', 'indirim')).toMatchObject({ kopya: 2 });
      await bas(['a', 2]);
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
    });

    it('iki etiket de basıldıysa ikisinin satırı da durur, ürün indirimdeyken hiçbir listede "bitti" görünmez', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      await bas(['a', 2, 'indirim']);
      await bas(['a', 1]);
      expect(kayit('a')).toMatchObject({ fiyat: 80_000, kopya: 1 });
      expect(kayit('a', 'indirim')).toMatchObject({ fiyat: 80_000, kopya: 2 });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 0 });
      // İndirim bitince alttaki ürün etiketi de indirimli fiyatla: yeniden basılmalı
      degistir('a', { price: 100_000, listPrice: null });
      expect(await liste('biten')).toMatchObject([{ productId: 'a', alttaki: false }]);
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 1 });
    });

    it('yazılırken fiyatı değişen etiketin satırında basılı fiyat durur: ürün yine listededir', async () => {
      const yaz = sanal!.yaz.bind(sanal);
      const yazarken = (o: Parameters<typeof degistir>[1]) => {
        sanal!.yaz = async (yol, veri, bekliyor) => {
          await yaz(yol, veri, bekliyor);
          degistir('a', o);
          sanal!.yaz = yaz;
        };
      };
      degistir('a', { price: 110_000 });
      yazarken({ price: 130_000 });
      expect(await bas(['a', 1])).toMatchObject({ atlanan: [{ productId: 'a', neden: 'degisti', gonderilen: 1 }] });
      expect(kayit('a')).toEqual({ fiyat: 110_000, eski: null, kaynak: null, kopya: 1 });
      expect(await liste('degisen')).toMatchObject([{ productId: 'a', fiyat: 130_000, raftaki: { fiyat: 110_000 } }]);

      // İndirimi biten ürün: çıkan ürün etiketi geçersiz, indirim etiketi hâlâ raftadır
      degistir('a', { price: 80_000, listPrice: 130_000 });
      await bas(['a', 2, 'indirim']);
      degistir('a', { price: 130_000, listPrice: null });
      yazarken({ price: 140_000 });
      await bas(['a', 2]);
      expect(kayit('a')).toEqual({ fiyat: 130_000, eski: null, kaynak: null, kopya: 2 });
      expect(kayit('a', 'indirim')).toMatchObject({ fiyat: 80_000, kopya: 2 });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 1 });
      expect(await liste('biten')).toMatchObject([{ productId: 'a', fiyat: 140_000, alttaki: false }]);
    });

    it('son etiketten eski fiyat yalnız basılmış ve en az 24 saattir raftaki etiketten; aynı fiyatla yeniden basmak süreyi baştan başlatmaz', async () => {
      const eski = async () => (await bilgi('a')).urun!.eski;
      // Temel satırı: taslak fiyat düzeltildi, hiç etiket basılmadı
      degistir('a', { price: 80_000 });
      expect([await eski(), (await bilgi('a')).etiket!.eskiFiyat]).toEqual([null, null]);
      expect(await liste('degisen')).toMatchObject([{ productId: 'a', eski: null }]);
      // Temelin fiyatıyla ilk kez basılan etiketin süresi basıldığı anda başlar
      const once = Date.now();
      degistir('a', { price: 100_000 });
      await bas(['a', 1]);
      expect(basildi('a')).toBeGreaterThanOrEqual(once);
      degistir('a', { price: 80_000 });
      expect(await eski()).toBeNull();

      degistir('a', { price: 100_000 });
      rafta('a', 23);
      const ilk = basildi('a');
      await bas(['a', 12]);
      expect([basildi('a'), kayit('a')!.kopya]).toEqual([ilk, 12]);
      degistir('a', { price: 80_000 });
      expect(await eski()).toBeNull();
      rafta('a', 24);
      expect(await eski()).toEqual({ kaynak: 'son', tutar: 100_000 });
      // Başka fiyatla basılan etiketin süresi yeniden başlar
      await bas(['a', 1]);
      expect(basildi('a')).toBeGreaterThanOrEqual(once);
      degistir('a', { price: 70_000 });
      expect(await eski()).toBeNull();
    });

    it('panel liste fiyatı göndermiyorsa eski fiyat son etiketten: indirim etiketi basılır, ikinci kez de; ürün etiketi basılınca kapanır', async () => {
      rafta('a', 48);
      degistir('a', { price: 80_000 });
      expect((await bilgi('a')).urun!.eski).toEqual({ kaynak: 'son', tutar: 100_000 });
      expect((await bilgi('a')).etiket).toMatchObject({ fiyat: 80_000, eskiFiyat: 100_000 });
      await bas(['a', 1, 'indirim']);
      expect(kayit('a', 'indirim')).toEqual({ fiyat: 80_000, eski: 100_000, kaynak: 'son', kopya: 1 });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 0 });
      await bas(['a', 3, 'indirim']);
      expect(kayit('a', 'indirim')).toMatchObject({ eski: 100_000, kaynak: 'son', kopya: 3 });
      degistir('a', { price: 100_000 });
      expect(await liste('biten')).toMatchObject([{ productId: 'a', eski: null, alttaki: true }]);
      // Yeni fiyat kalıcı: ürün etiketi basılınca indirim etiketi raftan kalkmıştır
      degistir('a', { price: 80_000 });
      await bas(['a', 3]);
      expect(kayit('a')).toMatchObject({ fiyat: 80_000, kopya: 3 });
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
      expect((await bilgi('a')).urun!.eski).toBeNull();
    });

    it('istemcinin gönderdiği eski fiyat basılmaz, yalnız karşılaştırılır; bir ürün işte bir kez geçer', async () => {
      rafta('a', 48);
      degistir('a', { price: 80_000 });
      const istek = async (eski: unknown) => h.call<{ code: string; satirlar: unknown }>('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: (await ekran()).ayar.surum, satirlar: [{ productId: 'a', kopya: 1, fiyat: 80_000, eski }] });
      expect(await istek({ kaynak: 'son', tutar: 150_000 })).toMatchObject({ status: 409, json: { code: 'fiyat_degisti', satirlar: [{ productId: 'a', fiyat: 80_000, eski: { kaynak: 'son', tutar: 100_000 } }] } });
      expect((await istek({ kaynak: 'uydurma', tutar: 100_000 })).status).toBe(422);
      // İki etiketi birden aynı işte istenemez: biri öbürünün satırını o işte kapatamaz
      const ikili = [null, { kaynak: 'son', tutar: 100_000 }].map((eski) => ({ productId: 'a', kopya: 1, fiyat: 80_000, eski }));
      expect((await h.call('kasa', 'POST', '/etiket/is', { id: no(++sira), ruloSurumu: (await ekran()).ayar.surum, satirlar: ikili })).status).toBe(422);
      // Hiç etiketi olmayan üründe eski fiyat yoktur
      degistir('yeni', { price: 80_000 });
      expect((await bilgi('yeni')).urun!.eski).toBeNull();
      expect(satirlar()).toHaveLength(2);
    });

    it('panel liste fiyatını kaldırırsa indirim etiketi yanlıştır; ürün etiketi basılınca listeden düşer', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      await bas(['a', 1, 'indirim']);
      degistir('a', { listPrice: null });
      expect(await idler('biten')).toEqual(['a']);
      // Alttaki ürün etiketinin fiyatı eski fiyat olabiliyorsa indirim sürebilir: fiyatı değişenlerde
      rafta('a', 48);
      expect([await idler('biten'), await idler('degisen')]).toEqual([[], ['a']]);
      await bas(['a', 1]);
      expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
    });

    it('gizli, kaldırılmış ve fiyatı 0 olan ürün hiçbir listede yok; geri gelince yine var. Silinen ürünün satırı da silinir', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      await bas(['a', 1, 'indirim']);
      degistir('a', { price: 100_000, listPrice: null });
      degistir('b', { price: 90_000 });
      expect(await sayilar()).toEqual({ degisen: 1, rafta: 1, biten: 1 });
      for (const kapali of [{ hidden: true }, { extRemovedAt: 5 }, { price: 0 }]) {
        for (const id of ['a', 'b']) degistir(id, kapali);
        expect(await sayilar(), JSON.stringify(kapali)).toEqual({ degisen: 0, rafta: 0, biten: 0 });
        degistir('a', { hidden: false, extRemovedAt: null, price: 100_000 });
        degistir('b', { hidden: false, extRemovedAt: null, price: 90_000 });
      }
      expect(await sayilar()).toEqual({ degisen: 1, rafta: 1, biten: 1 });
      await h.ok('patron', 'DELETE', '/admin/products/a');
      expect(satirlar().filter((s) => s.productId === 'a')).toEqual([]);
      urun('a');
    });

    it('yarıda durdurulan işte yalnız etiketi giden ürünün satırı yazılır, gittiği kadar', async () => {
      const yaz = sanal!.yaz.bind(sanal);
      let giden = 0;
      let birak: () => void = () => undefined;
      sanal!.yaz = (yol, veri, bekliyor) => (giden++ < 2 ? yaz(yol, veri, bekliyor) : new Promise<void>((tamam) => (birak = tamam)).then(() => yaz(yol, veri, bekliyor)));
      for (const id of ['a', 'b', 'tukendi']) degistir(id, { price: 90_000 });
      const { id } = await basla(['a', 5], ['b', 12], ['tukendi', 1]);
      await olsun({ gonderilen: 10 });
      await vi.waitFor(() => expect(giden).toBe(3));
      await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
      birak();
      await olsun({ asama: 'iptal', gonderilen: 15 });
      expect([kayit('a'), kayit('b'), kayit('tukendi')]).toEqual([
        { fiyat: 90_000, eski: null, kaynak: null, kopya: 5 },
        { fiyat: 90_000, eski: null, kaynak: null, kopya: 10 },
        undefined,
      ]);
    });

    describe('yarıda durdurulan işin yenilemediği etiketler rafta', () => {
      /** İşin ilk `obek` öbeği gider (öbekte en çok 5 etiket), sonra yazıcı çıkarılır ve iş durdurulur */
      const yarida = async (obek: number, ...istek: Parameters<typeof basla>) => {
        const yaz = sanal!.yaz.bind(sanal);
        let giden = 0;
        sanal!.yaz = (yol, veri, bekliyor) => (giden++ < obek ? yaz(yol, veri, bekliyor) : Promise.reject(new kopru.EtiketKopruError('yazilamadi', 'çıkarıldı', false)));
        const { id } = await basla(...istek);
        await olsun({ asama: 'yarida', gonderilen: obek * 5 });
        await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
        await olsun({ asama: 'iptal' });
        sanal!.yaz = yaz;
      };
      const degisen = async () => (await liste('degisen')).map((s) => [s.productId, s.raftaki.fiyat, s.fiyat, s.kopya]);

      it('fiyatı değişen ürün kalan sayısıyla listede durur; kalanı basılınca düşer, sayı ikisinin toplamıdır', async () => {
        degistir('a', { price: 90_000 });
        await bas(['a', 12]);
        degistir('a', { price: 80_000 });
        await yarida(1, ['a', 12]);
        expect(await degisen()).toEqual([['a', 90_000, 80_000, 7]]);
        expect(await sayilar()).toMatchObject({ degisen: 1 });
        // Kalanı da yarıda kalırsa
        await yarida(1, ['a', 7]);
        expect(await degisen()).toEqual([['a', 90_000, 80_000, 2]]);
        await bas(['a', 2]);
        expect(await degisen()).toEqual([]);
        expect(kayit('a')).toMatchObject({ fiyat: 80_000, kopya: 12 });
      });

      it('fiyat yeniden değişirse yeni ve eski etiketler birlikte sayılır; eskisine dönerse yalnız yeni basılanlar yanlıştır', async () => {
        degistir('a', { price: 80_000 });
        await yarida(1, ['a', 12]);
        degistir('a', { price: 70_000 });
        expect(await degisen()).toEqual([['a', 80_000, 70_000, 12]]);
        degistir('a', { price: 100_000 });
        expect(await degisen()).toEqual([['a', 80_000, 100_000, 5]]);
        await yarida(0, ['a', 5]);
        expect(await degisen()).toEqual([['a', 80_000, 100_000, 5]]);
        await bas(['a', 5]);
        expect(await degisen()).toEqual([]);
      });

      it('indirim etiketi yarıda kaldı: altında yalnız eski ürün etiketi olanlar listede, indirim etiketi rafta; ikisi de kapanır', async () => {
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        expect(await degisen()).toEqual([['a', 100_000, 80_000, 7]]);
        expect(await liste('rafta')).toMatchObject([{ productId: 'a', raftaki: { fiyat: 80_000, eski: 100_000 }, kopya: 5 }]);
        // İndirim bitti: 7 yerde ürün etiketi zaten doğru, yalnız 5 indirim etiketi kalkacak
        degistir('a', { price: 100_000, listPrice: null });
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 1 });
        expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 5 }]);
        await bas(['a', 5]);
        // 12 yerin hepsinde 100.000 yazan ürün etiketi var: 7'si hiç değişmedi, 5'i yeni
        degistir('a', { price: 110_000 });
        expect(await degisen()).toEqual([['a', 100_000, 110_000, 12]]);
      });

      it('"Alttaki etiket duruyor" kalanı da kapatır; etiketi doğru olan ürünün yeniden basımı yarıda kalınca listeye girmez', async () => {
        await bas(['a', 1]);
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        degistir('a', { price: 100_000, listPrice: null });
        expect(await kapat('a')).toMatchObject({ status: 200 });
        expect(vt.db.select().from(vt.schema.syncState).where(eq(vt.schema.syncState.key, raf.RAF_KALAN_KEY)).get()?.value ?? {}).toEqual({});
        await yarida(1, ['b', 12]);
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
      });

      it('önceki yarım işin kalanı dururken öbek öbek giden etiketler bir kez sayılır', async () => {
        // İndirim etiketleri yarıda kaldı: 5 yerde indirim etiketi, 7 yerde yalnız ürün etiketi
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        degistir('a', { price: 110_000, listPrice: null });
        // Yeni fiyatın etiketleri de yarıda kaldı
        await yarida(3, ['a', 20]);
        expect(kayit('a')).toMatchObject({ fiyat: 110_000, kopya: 15 });
        await bas(['a', 12]);
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
      });

      it('fiyat eskisine dönünce yenilenmemiş etiketler doğru etiketlere katılır', async () => {
        degistir('a', { price: 80_000 });
        await yarida(1, ['a', 12]);
        degistir('a', { price: 100_000 });
        await bas(['a', 5]);
        expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 12 });
        degistir('a', { price: 120_000 });
        expect(await degisen()).toEqual([['a', 100_000, 120_000, 12]]);
      });

      it('iki iş art arda yarıda kaldı: kalanlar iki ayrı eski fiyatı taşır, fiyat birine dönse de öbürü unutulmaz', async () => {
        degistir('a', { price: 80_000 });
        await yarida(1, ['a', 12]);
        degistir('a', { price: 70_000 });
        await yarida(1, ['a', 12]);
        // Kalan 7 yerde 80.000 de 100.000 de yazıyor olabilir: yalnız 5 yeni etiket değil, hepsi yenilenir
        degistir('a', { price: 80_000 });
        expect(await degisen()).toEqual([['a', 70_000, 80_000, 12]]);
      });

      it('kalanı karışık olan üründe "Alttaki etiket duruyor" sunulmaz', async () => {
        degistir('a', { price: 90_000 });
        await yarida(1, ['a', 12]);
        // 5 yerde 90.000, 7 yerde 100.000 yazan ürün etiketi var; indirim etiketi 5 yere yapıştı
        degistir('a', { price: 80_000, listPrice: 90_000 });
        await yarida(1, ['a', 12, 'indirim']);
        degistir('a', { price: 90_000, listPrice: null });
        expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 12, alttaki: false }]);
        expect(await kapat('a')).toMatchObject({ status: 409, json: { code: 'raf_kapanmaz' } });
      });

      it('fiyatı doğru ürün etiketlerinin üstüne indirim etiketi yarıda kaldı: fiyat değişince hepsi sayılır', async () => {
        degistir('a', { price: 80_000 });
        await bas(['a', 12]);
        degistir('a', { listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 1, biten: 0 });
        degistir('a', { price: 70_000 });
        expect(await degisen()).toEqual([['a', 80_000, 70_000, 12]]);
      });

      it('indirimi biten ürünün etiketleri yarıda kaldı: listede yalnız kalkmayan indirim etiketleri sayılır, kalanı basılınca sayı ikisinin toplamıdır', async () => {
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await bas(['a', 12, 'indirim']);
        degistir('a', { price: 110_000, listPrice: null });
        await yarida(1, ['a', 12]);
        expect(await liste('biten')).toMatchObject([{ productId: 'a', raftaki: { fiyat: 80_000, eski: 100_000 }, kopya: 7, alttaki: false }]);
        // Fiyat yeniden değişirse yeni basılan 5 etiket de yanlıştır
        degistir('a', { price: 120_000 });
        expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 12 }]);
        degistir('a', { price: 110_000 });
        await bas(['a', 7]);
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
        degistir('a', { price: 130_000 });
        expect(await degisen()).toEqual([['a', 110_000, 130_000, 12]]);
      });

      it('indirim sürerken yarıda kalan ürün etiketleri indirim etiketlerini iki kez saydırmaz', async () => {
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await bas(['a', 12, 'indirim']);
        degistir('a', { price: 70_000 });
        await yarida(1, ['a', 12]);
        expect(await degisen()).toEqual([['a', 80_000, 70_000, 12]]);
      });

      it('fiyat eskisine dönünce öbek öbek basılan etiketler de yenilenmemişlere katılır', async () => {
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(2, ['a', 24, 'indirim']);
        degistir('a', { price: 100_000, listPrice: null });
        expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 10 }]);
        await bas(['a', 10]);
        expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 24 });
      });

      it('fiyat etiketler yazıcıya giderken değişirse raftakiler eksilmiş sayılmaz', async () => {
        await bas(['a', 12]);
        degistir('a', { price: 80_000 });
        const yaz = sanal!.yaz.bind(sanal);
        sanal!.yaz = async (yol, veri, bekliyor) => {
          await yaz(yol, veri, bekliyor);
          degistir('a', { price: 100_000 });
        };
        await basla(['a', 12]);
        await olsun({ asama: 'bitti' });
        sanal!.yaz = yaz;
        // Asılmadılarsa 12 yerde 100.000 duruyor, asıldılarsa 5 yerde 80.000
        expect(await degisen()).toEqual([['a', 80_000, 100_000, 5]]);
        degistir('a', { price: 80_000 });
        expect(await degisen()).toEqual([['a', 100_000, 80_000, 12]]);
      });

      it('etiketler giderken gelen, indirim olmayan liste fiyatı işi geçersiz kılmaz', async () => {
        await bas(['a', 12]);
        degistir('a', { price: 80_000 });
        const yaz = sanal!.yaz.bind(sanal);
        sanal!.yaz = async (yol, veri, bekliyor) => {
          await yaz(yol, veri, bekliyor);
          degistir('a', { listPrice: 80_000 });
        };
        await bas(['a', 12]);
        sanal!.yaz = yaz;
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
        expect(kayit('a')).toMatchObject({ fiyat: 80_000, kopya: 12 });
      });

      const rafta12 = (at = 1) => vt.db.update(L()).set({ copies: 12, at }).where(and(eq(L().productId, 'a'), eq(L().tur, 'urun'))).run();
      const onerilen = async (ad: 'degisen' | 'biten') => (await liste(ad)).find((s) => s.productId === 'a')?.kopya;

      it('hiçbir iş yarıda kalmadan indirim gelip gittikçe önerilen sayı büyümez', async () => {
        rafta12();
        for (let n = 0; n < 4; n++) {
          degistir('a', { price: 80_000, listPrice: 100_000 });
          expect(await onerilen('degisen')).toBe(12);
          await bas(['a', 12, 'indirim']);
          degistir('a', { price: 100_000, listPrice: null });
          expect(await onerilen('biten')).toBe(12);
          await bas(['a', 12]);
          expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
        }
        expect(kayit('a')).toMatchObject({ kopya: 12 });
      });

      it('liste fiyatı gidip gelirken yarıda kalan ürün etiketlerinin üstüne basılan indirim etiketleri de sayılır', async () => {
        // Yeni basıldı: fiyatı daha eski fiyat sayılmaz
        rafta12(Date.now());
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await bas(['a', 12, 'indirim']);
        degistir('a', { listPrice: null });
        await yarida(1, ['a', 12]);
        degistir('a', { listPrice: 100_000 });
        await bas(['a', 5, 'indirim']);
        degistir('a', { price: 100_000, listPrice: null });
        // 7'si hiç kalkmadı, 5'i yeni basıldı
        expect(await onerilen('biten')).toBe(12);
        await bas(['a', 12]);
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
      });

      it('önceki sürümde geçen günlerden sonra eski kayıt sayılmaz', async () => {
        rafta12();
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        expect(await onerilen('degisen')).toBe(7);
        // Önceki sürüm indirim bitince 12 ürün etiketi bastı: satırları yazdı, yarıda kalanların kaydına dokunmadı
        vt.db.delete(L()).where(and(eq(L().productId, 'a'), eq(L().tur, 'indirim'))).run();
        vt.db.update(L()).set({ price: 110_000, copies: 12, at: Date.now() }).where(eq(L().productId, 'a')).run();
        degistir('a', { price: 110_000, listPrice: null });
        expect(await sayilar()).toEqual({ degisen: 0, rafta: 0, biten: 0 });
        degistir('a', { price: 120_000 });
        expect(await onerilen('degisen')).toBe(12);
      });

      it('indirim etiketinin altında eski fiyat kalmış olabilir: "Alttaki etiket duruyor" sunulmaz', async () => {
        rafta12();
        degistir('a', { price: 80_000 });
        await yarida(1, ['a', 12]);
        // Yenilenmeyen 7 yere indirim etiketi: altlarında 100.000 yazıyor, satırda 80.000
        degistir('a', { listPrice: 100_000 });
        await bas(['a', 7, 'indirim']);
        degistir('a', { listPrice: null });
        expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 7, alttaki: false }]);
        expect(await kapat('a')).toMatchObject({ status: 409, json: { code: 'raf_kapanmaz' } });
      });

      it('indirimi biten ürünün etiketleri yarıda kaldı, sonra alttakilerin durduğu görüldü: 12 yerin hepsi sayılır', async () => {
        rafta12();
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await bas(['a', 12, 'indirim']);
        degistir('a', { price: 100_000, listPrice: null });
        await yarida(1, ['a', 12]);
        expect(await liste('biten')).toMatchObject([{ kopya: 7, alttaki: true }]);
        expect(await kapat('a')).toMatchObject({ status: 200 });
        degistir('a', { price: 110_000 });
        expect(await onerilen('degisen')).toBe(12);
      });

      it('ürün etiketleri yazıcıya giderken indirim bittiyse indirim etiketleri kalkmış sayılmaz', async () => {
        rafta12();
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await yarida(1, ['a', 12, 'indirim']);
        const yaz = sanal!.yaz.bind(sanal);
        let giden = 0;
        sanal!.yaz = async (yol, veri, bekliyor) => {
          await yaz(yol, veri, bekliyor);
          if (++giden === 2) degistir('a', { listPrice: null });
        };
        await bas(['a', 7]);
        sanal!.yaz = yaz;
        expect(kayit('a', 'indirim')).toMatchObject({ kopya: 5 });
        expect((await sayilar()).biten + (await sayilar()).degisen).toBe(1);
      });

      it('indirim tutarı değişip yarıda kalınca "İndirim etiketi rafta" iki tutarı taşıyanların hepsini sayar', async () => {
        rafta12();
        degistir('a', { price: 80_000, listPrice: 100_000 });
        await bas(['a', 12, 'indirim']);
        degistir('a', { price: 70_000 });
        await yarida(1, ['a', 12, 'indirim']);
        expect(await onerilen('degisen')).toBe(7);
        expect(await liste('rafta')).toMatchObject([{ productId: 'a', raftaki: { fiyat: 70_000, eski: 100_000 }, kopya: 12 }]);
      });

      it('önerilen sayı bir işin alabileceğini geçmez', async () => {
        await bas(['a', 100]);
        degistir('a', { price: 80_000 });
        const yaz = sanal!.yaz.bind(sanal);
        // Fiyat ilk öbek giderken değişir: o 5 etiketin asılıp asılmadığı bilinmez, 100 eski etiketle birlikte sayılır
        sanal!.yaz = async (yol, veri, bekliyor) => {
          await yaz(yol, veri, bekliyor);
          degistir('a', { price: 70_000 });
        };
        await bas(['a', 100]);
        sanal!.yaz = yaz;
        expect((await degisen())[0]![3]).toBe(100);
      });

      it('"çıkmadı" denen etiket kalana geri eklenir', async () => {
        degistir('a', { price: 90_000 });
        const yaz = sanal!.yaz.bind(sanal);
        let giden = 0;
        sanal!.yaz = (yol, veri, bekliyor) => (giden++ < 2 ? yaz(yol, veri, bekliyor) : Promise.reject(new kopru.EtiketKopruError('yazilamadi', 'çıkarıldı', false)));
        const { id } = await basla(['a', 12]);
        await olsun({ asama: 'yarida', gonderilen: 10 });
        expect(await degisen()).toEqual([['a', 100_000, 90_000, 2]]);
        await h.call('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: false });
        await olsun({ asama: 'yarida', gonderilen: 5 });
        expect(await degisen()).toEqual([['a', 100_000, 90_000, 7]]);
        await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
      });
    });

    it('indirimi biten ürünün etiketleri yarıda kaldıysa ürün listede kalır', async () => {
      degistir('a', { price: 80_000, listPrice: 100_000 });
      await bas(['a', 12, 'indirim']);
      degistir('a', { price: 100_000, listPrice: null });
      const yaz = sanal!.yaz.bind(sanal);
      let giden = 0;
      sanal!.yaz = (yol, veri, bekliyor) => (giden++ ? Promise.reject(new kopru.EtiketKopruError('yazilamadi', 'çıkarıldı', false)) : yaz(yol, veri, bekliyor));
      const { id } = await basla(['a', 12]);
      await olsun({ asama: 'yarida', gonderilen: 5 });
      await h.ok('kasa', 'POST', `/etiket/is/${id}/iptal`);
      expect(kayit('a')).toMatchObject({ kopya: 5 });
      // 12 indirim etiketinin 5'i kalktı
      expect(await liste('biten')).toMatchObject([{ productId: 'a', kopya: 7 }]);
    });

    it('fiyatı baskıdan önce değişen ürün atlanır, satırı değişmez; aynı etiket yeniden basılınca sayı azalmaz', async () => {
      const yaz = sanal!.yaz.bind(sanal);
      sanal!.yaz = (yol, veri, bekliyor) => {
        degistir('b', { price: 60_000 });
        return yaz(yol, veri, bekliyor);
      };
      degistir('a', { price: 90_000 });
      expect(await bas(['a', 4], ['b', 1])).toMatchObject({ atlanan: [{ productId: 'b', neden: 'degisti', gonderilen: 0 }] });
      expect(kayit('b')).toEqual({ fiyat: 100_000, eski: null, kaynak: null, kopya: 0 });
      // Yırtılan bir etiketin yerine: rafta yine dört etiket var
      await bas(['a', 1]);
      expect(kayit('a')).toMatchObject({ fiyat: 90_000, kopya: 4 });
      degistir('a', { price: 95_000 });
      await bas(['a', 1]);
      expect(kayit('a')).toMatchObject({ fiyat: 95_000, kopya: 1 });
    });

    it('"son etiket çıkmadı" denince satırı geri alınır, yeniden basılınca yazılır', async () => {
      degistir('a', { price: 90_000 });
      const yaz = sanal!.yaz.bind(sanal);
      let giden = 0;
      sanal!.yaz = (yol, veri, bekliyor) => (giden++ === 1 ? Promise.reject(new kopru.EtiketKopruError('yazilamadi', 'çıkarıldı', false)) : yaz(yol, veri, bekliyor));
      const { id } = await basla(['a', 1], ['b', 1]);
      await olsun({ asama: 'yarida', gonderilen: 1 });
      expect(kayit('a')).toMatchObject({ fiyat: 90_000, kopya: 1 });
      const tut = new Promise<void>((tamam) => {
        sanal!.yaz = async (yol, veri, bekliyor) => {
          expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 0 });
          tamam();
          sanal!.yaz = yaz;
          return yaz(yol, veri, bekliyor);
        };
      });
      await h.ok('kasa', 'POST', `/etiket/is/${id}/devam`, { sonEtiketCikti: false });
      await tut;
      await olsun({ asama: 'bitti', gonderilen: 2 });
      expect(kayit('a')).toMatchObject({ fiyat: 90_000, kopya: 1 });
    });
  });

  it('iş kapandıktan sonra kaybolan yazıcının etiketleri çıkmamış sayılır: ürün listede kalır', async () => {
    vt.db.delete(L()).run();
    for (const id of ['a', 'b']) degistir(id, { price: 90_000, listPrice: null });
    vt.db.insert(L()).values(['a', 'b'].map((productId) => ({ productId, tur: 'urun' as const, price: 100_000, copies: 2, at: 1 }))).run();
    vt.db.insert(L()).values({ productId: 'a', tur: 'indirim', price: 80_000, oldPrice: 100_000, oldSource: 'panel', copies: 3, at: 1 }).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
    const v = kur({ dil: 'zpl', hiz: 4 });
    await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ dil: 'zpl', dpi: 203 }));
    await new Promise((r) => setTimeout(r, 20));
    const asil = v.yaz.bind(v);
    v.yaz = async (yol, veri, bekliyor) => {
      v.kagit(false);
      return asil(yol, veri, bekliyor);
    };
    await basla(['a', 4]);
    await olsun({ asama: 'bitti', gonderilen: 4 });
    expect([kayit('a'), kayit('a', 'indirim')]).toMatchObject([{ fiyat: 90_000, kopya: 4 }, undefined]);
    await v.kapatAc();
    v.kagit(true);
    await olsun({ yazicida: 0, bilinmeyen: [{ ad: 'Urun a', kopya: 4 }] });
    expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 2 });
    expect(kayit('a', 'indirim')).toMatchObject({ fiyat: 80_000, kopya: 3 });
    expect(await liste('degisen').then((l) => l.map((s) => [s.productId, s.kopya]))).toEqual([['a', 3], ['b', 2]]);
  });

  it('yazıcının belleğinden silinen etiket basılmamış sayılır: ürün listede kalır', async () => {
    vt.db.delete(L()).run();
    for (const id of ['a', 'b']) degistir(id, { price: 90_000, listPrice: null });
    vt.db.insert(L()).values(['a', 'b'].map((productId) => ({ productId, tur: 'urun' as const, price: 100_000, copies: 2, at: 1 }))).run();
    vt.db.delete(vt.schema.syncState).where(eq(vt.schema.syncState.key, 'etiket.yazici')).run();
    const v = kur({ dil: 'zpl', hiz: 4 });
    await vi.waitFor(async () => expect((await ekran()).yazici).toMatchObject({ dil: 'zpl', dpi: 203 }));
    await new Promise((r) => setTimeout(r, 20));
    v.kagit(false);
    // Zebra kâğıtsızken yeni etiket gitmez: kâğıt varken gider, çıkmadan biter
    v.kagit(true);
    const asil = v.yaz.bind(v);
    v.yaz = async (yol, veri, bekliyor) => {
      if (!Buffer.from(veri).toString('latin1').startsWith('~JA')) v.kagit(false);
      return asil(yol, veri, bekliyor);
    };
    await basla(['a', 1]);
    await olsun({ asama: 'bitti', gonderilen: 1 });
    expect(kayit('a')).toMatchObject({ fiyat: 90_000, kopya: 1 });
    // Etiket yazıcıda beklerken fiyatı değişti: bellek silinir
    degistir('a', { price: 85_000 });
    await vi.waitFor(async () => expect((await ekran()).is!.atlanan).toMatchObject([{ productId: 'a', neden: 'degisti', belirsiz: 1 }]), { timeout: 4000 });
    expect(kayit('a')).toMatchObject({ fiyat: 100_000, kopya: 2 });
    expect(await idler('degisen')).toContain('a');
  });

  it('beş bin üründe listeler ürün sayısından bağımsız sayıda sorguyla ve çabuk gelir, sayfa sayfa', async () => {
    const categoryId = vt.db.select().from(vt.schema.categories).all()[0]!.id;
    vt.tx((t) => {
      for (let n = 0; n < 5000; n++) {
        t.insert(U()).values({ id: `cok${n}`, categoryId, name: `Cok ${n}`, price: 90_000, listPrice: n % 2 ? 100_000 : null, updatedAt: 1 }).run();
        t.insert(L()).values({ productId: `cok${n}`, tur: 'urun', price: 100_000, copies: 1, at: 1 }).run();
        if (n % 5 === 0) t.insert(L()).values({ productId: `cok${n}`, tur: 'indirim', price: 70_000, oldPrice: 90_000, oldSource: 'panel', copies: 2, at: 1 }).run();
      }
    });
    const sorgu = vi.spyOn(vt.db, 'select');
    const olc = async <T>(yol: string) => {
      sorgu.mockClear();
      const at = performance.now();
      const yanit = await h.ok<T>('kasa', 'GET', yol);
      return { yanit, ms: performance.now() - at, sorgu: sorgu.mock.calls.length };
    };
    const say = await olc<RafSayilariDTO>('/etiket/raf');
    expect(say.yanit.degisen).toBeGreaterThanOrEqual(5000);
    expect(say.yanit).toMatchObject({ rafta: 1000 });
    const sayfa = await olc<RafListesiDTO>('/etiket/raf/urunler?liste=degisen&sayfa=2');
    expect(sayfa.yanit.satirlar).toHaveLength(500);
    expect(sayfa.yanit.toplam).toBe(say.yanit.degisen);
    expect(Math.max(say.sorgu, sayfa.sorgu)).toBeLessThan(12);
    expect(Math.max(say.ms, sayfa.ms)).toBeLessThan(1500);
    sorgu.mockRestore();
    vt.tx((t) => t.delete(U()).where(sql`id like 'cok%'`).run());
    expect(satirlar().some((s) => s.productId.startsWith('cok'))).toBe(false);
  });

  it('"Denemeyi bitir" satırları silmez: kâğıt etiket rafta kalır', async () => {
    const [once, temel] = [satirlar(), temeli()];
    expect(once.length).toBeGreaterThan(0);
    const r = await h.ok<{ already?: boolean }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '735190' });
    expect(r.already).toBeFalsy();
    expect(satirlar()).toEqual(once);
    expect(temeli()).toEqual(temel);
  });
});
