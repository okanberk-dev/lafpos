import { createHmac } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { IKIZ_DUZELTME_YALNIZ_SAHIP, imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru, type UyeRolu } from '@shared/kontrol';
import { elleSecimi, IKIZ_ISTASYON_NOTU, IKIZ_PLATFORM_NOTU } from '@shared/menu-ikiz';
import type { BootstrapDTO } from '@shared/types';
import { ikizIstasyonDuzeltmesi, ikizPlatformDuzeltmesi } from '../src/pages/kontrol/yardimci';
import { type Harness, startApp } from './harness';

/**
 * Yerel ikizin dikkat notlarını Uzaktan'dan gidermek (0.42.0): sipariş fişinin yeri (`urun.duzenle` istasyonu, siteden
 * gelen üründe de) ve paket platformu eşlemesi (`platform.ikiz`). Komutlar bulutun yapacağı gibi imzalanıp kasanın nabız
 * yanıtı yoluyla işlenir; her düzeltmeden sonra kuru çalıştırma (`ikizPlani`) o notu artık çıkarmaz
 */
const SECRET = 'd'.repeat(40);
const SAHIP = 'sahip@laffogato.test';
const YONETICI = 'mudur@laffogato.test';
let h: Harness;
let KURULUM = '';
let client: typeof import('../server/db/client');
let ikiz: typeof import('../server/sync/menu-ikiz');
const ids: Record<string, string> = {};

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-ikiz.test', cloudSecret: SECRET });
  KURULUM = (await import('../server/sync/merkez')).identity().id;
  client = await import('../server/db/client');
  ikiz = await import('../server/sync/menu-ikiz');
  const { db, schema } = client;
  // Marina gibi: siteli Americano gizli, aynı adlı yerel kopya satılıyor; yerel kopyanın fişi mutfağa düşüyor
  const s = db.select().from(schema.products).where(eq(schema.products.name, 'Americano')).get()!;
  db.update(schema.products).set({ hidden: true }).where(eq(schema.products.id, s.id)).run();
  const mutfak = db.select().from(schema.stations).where(eq(schema.stations.kind, 'mutfak')).get()!;
  const bar = db.select().from(schema.stations).where(eq(schema.stations.kind, 'bar')).get()!;
  const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { name: 'AMERICANO', categoryId: s.categoryId, price: s.price, kdvRate: s.kdvRate, stationId: mutfak.id });
  const POG = schema.productOptionGroups;
  for (const g of db.select().from(POG).where(eq(POG.productId, s.id)).all()) db.insert(POG).values({ ...g, productId: id }).run();
  Object.assign(ids, { yerel: id, site: s.id, mutfak: mutfak.id, bar: bar.id });
  // İki platformun eşlemesi yerel kopyada, bir başkası başka üründe (dokunulmaz)
  const latte = db.select().from(schema.products).where(eq(schema.products.name, 'Latte')).get()!;
  const now = Date.now();
  db.insert(schema.platformProducts)
    .values([
      { id: 'pp_ys', platform: 'yemeksepeti', externalId: 'ys-1', name: 'Americano (YS)', productId: id, lastSeenAt: now, createdAt: now },
      { id: 'pp_tr', platform: 'trendyol', externalId: 'tr-1', name: 'Americano (TY)', productId: id, lastSeenAt: now, createdAt: now },
      { id: 'pp_latte', platform: 'getir', externalId: 'g-1', name: 'Latte', productId: latte.id, lastSeenAt: now, createdAt: now },
    ])
    .run();
  ids.latte = latte.id;
}, 60_000);
afterAll(() => h?.cleanup());

let seq = 0;
const yeniId = () => `k_ikizd${String(++seq).padStart(4, '0')}abcdefghijkl`;

function komut(tur: KomutTuru, veri: unknown, o: { kim?: string; rol?: UyeRolu } = {}): KomutKaydi {
  const d = komutDogrula(tur, veri);
  if (!d.ok) throw new Error(d.hata);
  const base = { id: yeniId(), tur: d.tur, veri: d.veri, at: Date.now(), kim: o.kim ?? SAHIP, kurulum: KURULUM, rol: o.rol ?? 'sahip' };
  return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
}

async function uygula(...komutlar: KomutKaydi[]): Promise<KomutSonucu[]> {
  const { kontrolYaniti } = await import('../server/sync/kontrol');
  await kontrolYaniti({ durumIste: false, komutlar });
  const { getSyncState } = await import('../server/lib/settings');
  const list = getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? [];
  return komutlar.map((c) => list.find((s) => s.id === c.id)!);
}

const satir = () => ikiz.ikizPlaniniCikar().plan.satirlar.find((s) => s.yerelId === ids.yerel)!;
const urun = (id: string) => client.db.select().from(client.schema.products).where(eq(client.schema.products.id, id)).get()!;
const eslemeler = () => Object.fromEntries(client.db.select().from(client.schema.platformProducts).all().map((r) => [r.id, r.productId]));
const kayitlar = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === action);
/** Uzaktan'ın gördüğü açılış verisi (kasanın itilen özeti gibi): ürünler, kategoriler, istasyonlar */
const boot = (): Pick<BootstrapDTO, 'products' | 'categories' | 'stations'> => {
  const { db, schema } = client;
  return {
    products: db.select().from(schema.products).all() as unknown as BootstrapDTO['products'],
    categories: db.select().from(schema.categories).all() as unknown as BootstrapDTO['categories'],
    stations: db.select().from(schema.stations).all() as unknown as BootstrapDTO['stations'],
  };
};

describe('yerel ikizin notlarını Uzaktan’dan gidermek', () => {
  it('kasanın özeti iki yeteneği bildirir: istasyonlu düzenleme ve paket eşlemesinin taşınması', async () => {
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    const d = kontrolDurumu();
    expect(d.urunIstasyon).toBe(true);
    expect(d.turler).toContain('platform.ikiz');
  });

  it('başlangıçta satır iki dikkat notu taşır: fişin yeri ve paket eşlemesi; toplu uygulamaya girmez', () => {
    const s = satir();
    expect(s).toMatchObject({ durum: 'uygulanir', ikizId: ids.site });
    expect(s.uyari).toContain(IKIZ_ISTASYON_NOTU);
    expect(s.uyari).toContain(IKIZ_PLATFORM_NOTU);
    expect(elleSecimi([s]).secilen).toHaveLength(0);
  });

  it('bilinmeyen istasyon yazılmaz; okunur nedenle reddedilir', async () => {
    const [r] = await uygula(komut('urun.duzenle', { id: ids.site, istasyon: 'st_yok' }));
    expect(r).toMatchObject({ durum: 'reddedildi', mesaj: 'Hazırlık yeri (istasyon) kasada yok; ekranı yenileyip yeniden deneyin' });
    expect(urun(ids.site).stationId).toBeNull();
  });

  it('“Fişin yerini eşitle”: siteli kopyaya yerel kopyanın yeri yazılır, denetim kaydına geçer; not kalkar, eşleme notu kalır', async () => {
    const d = ikizIstasyonDuzeltmesi(satir(), boot());
    expect(d).toEqual({ veri: { id: ids.site, istasyon: ids.mutfak }, yer: '“Mutfak”' });
    const [r] = await uygula(komut('urun.duzenle', (d as { veri: unknown }).veri));
    expect(r).toMatchObject({ durum: 'uygulandi', ozet: 'Ürün düzenle: Americano (fiş yeri kategorinin yeri → Mutfak)' });
    expect(urun(ids.site)).toMatchObject({ stationId: ids.mutfak, hidden: true, price: urun(ids.yerel).price });
    const k = kayitlar('menu.product').find((a) => a.entityId === ids.site)!;
    expect(k.message).toContain('Americano ürününü düzenledi: sipariş fişinin yeri kategorinin yeri → “Mutfak”');
    const s = satir();
    expect(s.uyari ?? '').not.toContain(IKIZ_ISTASYON_NOTU);
    expect(s.uyari).toContain(IKIZ_PLATFORM_NOTU);
    // Satır artık düzeltilecek fiş yeri göstermez
    expect(ikizIstasyonDuzeltmesi(s, boot())).toBeNull();
  });

  it('paket eşlemesinin taşınması yalnız sahibin: yöneticininki reddedilir, eşleme değişmez', async () => {
    const once = eslemeler();
    const [r] = await uygula(komut('platform.ikiz', { yerelId: ids.yerel, ikizId: ids.site }, { kim: YONETICI, rol: 'yonetici' }));
    expect(r).toMatchObject({ durum: 'reddedildi', mesaj: IKIZ_DUZELTME_YALNIZ_SAHIP });
    expect(eslemeler()).toEqual(once);
  });

  it('ters yön (siteli → yerel) reddedilir', async () => {
    const [r] = await uygula(komut('platform.ikiz', { yerelId: ids.site, ikizId: ids.yerel }));
    expect(r.durum).toBe('reddedildi');
    expect(r.mesaj).toContain('kasada açılmış bir ürün değil');
    expect(eslemeler()).toMatchObject({ pp_ys: ids.yerel, pp_tr: ids.yerel });
  });

  it('“Paket eşlemesini siteli kopyaya taşı”: bütün platformların eşlemesi tek işlemde, tek denetim kaydıyla; satır notsuz kalır', async () => {
    const veri = ikizPlatformDuzeltmesi(satir());
    expect(veri).toEqual({ yerelId: ids.yerel, ikizId: ids.site });
    const onceKayit = kayitlar('platform.product_map').length;
    const [r] = await uygula(komut('platform.ikiz', veri));
    expect(r).toMatchObject({ durum: 'uygulandi', mesaj: '2 paket platformu eşlemesi (Yemeksepeti, Trendyol Go) siteli kopyaya taşındı', ozet: 'Paket eşlemesini siteli kopyaya taşı: AMERICANO' });
    expect(eslemeler()).toEqual({ pp_ys: ids.site, pp_tr: ids.site, pp_latte: ids.latte });
    const yeni = kayitlar('platform.product_map').slice(onceKayit);
    expect(yeni).toHaveLength(1);
    expect(yeni[0]).toMatchObject({ entityId: ids.site });
    expect(yeni[0]!.message).toContain('AMERICANO ürününe bağlı 2 paket platformu eşlemesini');
    // Kuru çalıştırma: iki not da kalktı, satır elle "Uygula"ya girer
    const s = satir();
    expect(s.uyari).toBeUndefined();
    expect(ikizPlatformDuzeltmesi(s)).toBeNull();
    expect(elleSecimi([s]).secilen.map((x) => x.yerelId)).toEqual([ids.yerel]);
  });

  it('yeniden gelen taşıma bir şey değiştirmez, uygulandı der', async () => {
    const [r] = await uygula(komut('platform.ikiz', { yerelId: ids.yerel, ikizId: ids.site }));
    expect(r).toMatchObject({ durum: 'uygulandi', mesaj: 'Yerel kopyaya bağlı paket eşlemesi yoktu; hiçbir şey değişmedi' });
  });

  it('istasyon null: siteli kopya kategorinin yerine döner', async () => {
    const [r] = await uygula(komut('urun.duzenle', { id: ids.site, istasyon: null }));
    expect(r.durum).toBe('uygulandi');
    expect(urun(ids.site).stationId).toBeNull();
  });
});
