import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { imzaMetni, KASA_URUNU_YALNIZ_SAHIP, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru, type UyeRolu } from '@shared/kontrol';
import { paraAyarla, tl } from '@shared/money';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Uzaktan'dan kasa ürünü (sitede olmayan) düzenleme ve kaldırma (`urun.duzenle`, `urun.kaldir`; docs/UZAKTAN-YONETIM.md)
 * ve kasadaki fiyat değişikliğinin denetim kaydı: yönetim ekranının ucuyla ve kurallarıyla uygulanır, siteden gelen ürüne
 * dokunmaz, fiyat değişikliği eski → yeni tutarla yazımla aynı işlemde kayda düşer, açık adisyondaki kalem eski fiyatıyla
 * kalır, kaldırılan ürün silinmez (satış ekranından çıkar, raporda kalır). Komutlar bulutun yapacağı gibi imzalanır
 */
const SECRET = 'u'.repeat(40);
const KIM = 'sahip@laffogato.test';
const YONETICI = 'mudur@laffogato.test';
let h: Harness;
let KURULUM = '';

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-urun.test', cloudSecret: SECRET });
  KURULUM = (await import('../server/sync/merkez')).identity().id;
  await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

let seq = 0;
const yeniId = () => `k_urun${String(++seq).padStart(4, '0')}abcdefghijkl`;

/** Bulutun kuyruğa koyduğu gibi: doğrulanmış veri, kurulum ve üyenin rolü, imza */
function komut(tur: KomutTuru, veri: unknown, o: { kim?: string; rol?: UyeRolu } = {}): KomutKaydi {
  const d = komutDogrula(tur, veri);
  if (!d.ok) throw new Error(d.hata);
  const base = { id: yeniId(), tur: d.tur, veri: d.veri, at: Date.now(), kim: o.kim ?? KIM, kurulum: KURULUM, rol: o.rol ?? 'sahip' };
  return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
}

/** Komutları nabız yanıtındaki gibi işler; her komutun bildirilecek sonucu */
async function uygula(...komutlar: (KomutKaydi | Record<string, unknown>)[]): Promise<KomutSonucu[]> {
  const { kontrolYaniti } = await import('../server/sync/kontrol');
  await kontrolYaniti({ durumIste: false, komutlar });
  const { getSyncState } = await import('../server/lib/settings');
  const list = getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? [];
  return komutlar.map((c) => list.find((s) => s.id === c.id)!);
}

async function urun(id: string) {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.products).where(eq(schema.products.id, id)).get();
}

async function kayitlar(action: string, entityId?: string) {
  const { db, schema } = await import('../server/db/client');
  return db
    .select()
    .from(schema.auditLog)
    .all()
    .filter((a) => a.action === action && (!entityId || a.entityId === entityId));
}

const urunAdi = (ad: string) => h.boot.products.find((p) => p.name === ad)!;

/** Yeni yerel ürün (kasanın yönetim ekranından) */
async function yerelUrun(name: string, price: number, extra: Record<string, unknown> = {}) {
  const categoryId = urunAdi('Yenilebilir bardak').categoryId;
  const { id } = await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId, name, price, kdvRate: 10, ...extra });
  return id;
}

async function tezgah(...productIds: string[]) {
  const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
  return h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: productIds.map((productId) => ({ productId, qty: 1 })) });
}

describe('Uzaktan: kasa ürünü düzenle ve kaldır', () => {
  it('siteden gelen ürüne ikisi de uygulanmaz: kasa yönetim ucunun nedeniyle reddeder, ürün değişmez, red kayda düşer', async () => {
    const latte = await urun(urunAdi('Latte').id);
    expect(latte?.extSource).toBe('laffogato');
    const [duz, kal] = await uygula(komut('urun.duzenle', { id: latte!.id, fiyat: latte!.price + 1000 }), komut('urun.kaldir', { id: latte!.id }));
    expect(duz).toMatchObject({ durum: 'reddedildi', mesaj: "Bu ürün siteden geliyor: ad, fiyat, boy, KDV ve kategori laffogato.net'in panelinde değişir. AsilPOS'ta yalnız kasa alanları düzenlenir" });
    expect(kal).toMatchObject({ durum: 'reddedildi', mesaj: 'Siteden gelen ürün laffogato.net\'in panelinde kaldırılır; AsilPOS\'ta "Gizle" kullanın' });
    expect(await urun(latte!.id)).toMatchObject({ price: latte!.price, hidden: latte!.hidden, active: latte!.active });
    // Kasanın kendi ucu da aynı kodla (Uzaktan nedeni yazıyla gösterir)
    const r = await h.call<{ code: string }>('patron', 'DELETE', `/admin/products/${latte!.id}`);
    expect([r.status, r.json.code]).toEqual([409, 'synced_field']);
    expect((await kayitlar('uzaktan.red')).filter((a) => a.message.startsWith(`Uzaktan (${KIM}) isteği reddedildi: `))).toHaveLength(2);
    expect(await kayitlar('menu.price', latte!.id)).toHaveLength(0);
  });

  it('urun.duzenle: ad, fiyat, L, KDV ve kategori yazılır; fiyatın eski → yeni denetim kaydı Uzaktan (e-posta) adıyla', async () => {
    const id = await yerelUrun('Karaoke saati', 40000);
    const hedefKategori = h.boot.categories.find((c) => c.id !== urunAdi('Yenilebilir bardak').categoryId)!;
    const eskiKategori = h.boot.categories.find((c) => c.id === urunAdi('Yenilebilir bardak').categoryId)!;
    const [r] = await uygula(komut('urun.duzenle', { id, fiyat: 45000, fiyatL: 52500, kdv: 20, ad: 'Karaoke  1 saat', kategori: hedefKategori.id }));
    // Kasanın özeti eski değerle (bulutun özeti yalnız yeni değeri bilir)
    expect(r).toMatchObject({
      durum: 'uygulandi',
      ozet: `Ürün düzenle: Karaoke saati (ad “Karaoke 1 saat”, kategori ${eskiKategori.name} → ${hedefKategori.name}, fiyat 400 → 450 ₺, L 525 ₺, KDV %10 → %20)`,
    });
    // Panelin satış adı eski adla sabitlendi (lafmaliyet adı boştu): reçete eşleşmesi kopmaz
    expect(await urun(id)).toMatchObject({ name: 'Karaoke 1 saat', price: 45000, priceL: 52500, kdvRate: 20, categoryId: hedefKategori.id, posName: 'KARAOKE SAATİ' });
    const [kayit] = await kayitlar('menu.price', id);
    expect(kayit).toMatchObject({
      userId: 'uzaktan',
      entity: 'product',
      message: `Uzaktan (${KIM}) Karaoke saati fiyatını değiştirdi: M ${tl(40000)} → ${tl(45000)}; L yok → ${tl(52500)}; KDV %10 → %20; ad “Karaoke saati” → “Karaoke 1 saat”; kategori ${eskiKategori.name} → ${hedefKategori.name}; panel satış adı korundu: KARAOKE SAATİ`,
      data: {
        from: { price: 40000, priceL: null, kdvRate: 10, name: 'Karaoke saati', categoryId: eskiKategori.id, posName: null },
        to: { price: 45000, priceL: 52500, kdvRate: 20, name: 'Karaoke 1 saat', categoryId: hedefKategori.id, posName: 'KARAOKE SAATİ' },
      },
    });
    // Tek boya dönüş ve yalnız ad: tek kayıt her biri; değişmeyen alan kayıt yazmaz
    const [tek, ad, ayni] = await uygula(komut('urun.duzenle', { id, fiyatL: null }), komut('urun.duzenle', { id, ad: 'Karaoke saati' }), komut('urun.duzenle', { id, fiyat: 45000 }));
    expect([tek!.durum, ad!.durum, ayni!.durum]).toEqual(['uygulandi', 'uygulandi', 'uygulandi']);
    expect(tek!.ozet).toBe('Ürün düzenle: Karaoke 1 saat (tek boy)');
    expect((await kayitlar('menu.price', id)).map((a) => a.message)).toEqual([kayit!.message, `Uzaktan (${KIM}) Karaoke 1 saat fiyatını değiştirdi: L ${tl(52500)} → yok`]);
    expect((await kayitlar('menu.product', id)).map((a) => a.message)).toEqual([`Patron yerel ürün ekledi: Karaoke saati`, `Uzaktan (${KIM}) Karaoke 1 saat ürününü düzenledi: ad “Karaoke 1 saat” → “Karaoke saati”`]);
    // Kasada olmayan kategori: yazılmaz (veritabanı kısıtı, 422), kayıt da yok
    const [kat] = await uygula(komut('urun.duzenle', { id, kategori: 'kategori-yok', fiyat: 47000 }));
    expect(kat).toMatchObject({ durum: 'reddedildi', mesaj: 'Gönderilen kayıtlardan biri bulunamadı (silinmiş olabilir); ekranı yenileyip yeniden deneyin' });
    expect((await urun(id))!.price).toBe(45000);
    expect(await kayitlar('menu.price', id)).toHaveLength(2);
    expect((await urun(id))!.categoryId).toBe(hedefKategori.id);
  });

  it('kasada yapılan fiyat değişikliği de eski → yeni tutarla kayda düşer; kayıt yazılamazsa fiyat da değişmez (tek işlem)', async () => {
    const id = await yerelUrun('Etkinlik girişi', 50000, { isService: true });
    await h.ok('patron', 'PATCH', `/admin/products/${id}`, { price: 60000 });
    const [kayit] = await kayitlar('menu.price', id);
    expect(kayit).toMatchObject({ message: `Patron Etkinlik girişi fiyatını değiştirdi: ${tl(50000)} → ${tl(60000)}`, data: { from: { price: 50000 }, to: { price: 60000 } } });
    // Yalnız kasa alanı (renk, sıra) ya da aynı fiyat: kayıt yok
    await h.ok('patron', 'PATCH', `/admin/products/${id}`, { price: 60000, favorite: true });
    expect(await kayitlar('menu.price', id)).toHaveLength(1);
    // Denetim kaydı yazımla aynı işlemde: kayıt düşerse ürün de eski fiyatında kalır
    const { Effects } = await import('../server/lib/effects');
    const asil = Effects.prototype.audit;
    const spy = vi.spyOn(Effects.prototype, 'audit').mockImplementation(function (this: InstanceType<typeof Effects>, t, entry) {
      if (entry.action === 'menu.price') throw new Error('disk dolu');
      return asil.call(this, t, entry);
    });
    try {
      const r = await h.call('patron', 'PATCH', `/admin/products/${id}`, { price: 70000 });
      expect(r.status).toBe(500);
    } finally {
      spy.mockRestore();
    }
    expect((await urun(id))!.price).toBe(60000);
    expect(await kayitlar('menu.price', id)).toHaveLength(1);
  });

  it('açık adisyondaki kalem eski fiyat ve KDV’siyle kalır; sonra eklenen yeni fiyatla gelir', async () => {
    const id = await yerelUrun('Kokteyl bileti', 30000);
    const o = await tezgah(id);
    expect(o.total).toBe(30000);
    const [r] = await uygula(komut('urun.duzenle', { id, fiyat: 35000, kdv: 20 }));
    expect(r!.durum).toBe('uygulandi');
    const ayni = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
    expect(ayni.items.map((i) => [i.unitPrice, i.basePrice, i.kdvRate])).toEqual([[30000, 30000, 10]]);
    expect(ayni.total).toBe(30000);
    const sonra = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: id, qty: 1 }] });
    expect(sonra.items.map((i) => [i.unitPrice, i.kdvRate])).toEqual([
      [30000, 10],
      [35000, 20],
    ]);
    expect(sonra.total).toBe(65000);
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'deneme' });
  });

  it('urun.kaldir silmez: satılmamış ürün de gizlenip satışa kapanır; satış ekranından çıkar, raporda kalır, geri gelir', async () => {
    const satilmamis = await yerelUrun('Kostüm kirası', 20000);
    const satilmis = await yerelUrun('Doğum günü pastası', 90000);
    // Satılmış ürün: kapanmış bir satış
    const o = await tezgah(satilmis);
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: o.total });
    const raporda = async () => (await h.ok<{ products: { name: string; qty: number; revenue: number }[] }>('patron', 'GET', '/reports/products')).products.find((p) => p.name === 'Doğum günü pastası');
    expect(await raporda()).toMatchObject({ qty: 1, revenue: 90000 });

    const [a, b] = await uygula(komut('urun.kaldir', { id: satilmamis }), komut('urun.kaldir', { id: satilmis }));
    expect(a).toMatchObject({ durum: 'uygulandi', ozet: 'Satıştan kaldır: Kostüm kirası' });
    expect(b).toMatchObject({ durum: 'uygulandi', ozet: 'Satıştan kaldır: Doğum günü pastası' });
    for (const id of [satilmamis, satilmis]) expect(await urun(id)).toMatchObject({ hidden: true, active: false });
    expect((await kayitlar('menu.product_delete', satilmamis))[0]).toMatchObject({
      userId: 'uzaktan',
      message: `Uzaktan (${KIM}) Kostüm kirası ürününü kaldırdı: satıştan çıktı, kasada gizli (geçmiş satışlar ve raporlar değişmez)`,
    });
    // Satış ekranı gizli ürünü göstermez, kasa satmaz; dünkü rapor aynı
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(boot.products.find((p) => p.id === satilmis)).toMatchObject({ hidden: true, active: false });
    const yeni = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    expect((await h.call<{ code: string }>('kasa', 'POST', `/orders/${yeni.id}/items`, { items: [{ productId: satilmis, qty: 1 }] })).json.code).toBe('sold_out');
    expect(await raporda()).toMatchObject({ qty: 1, revenue: 90000 });
    // Geri alma: Uzaktan'ın Kasada gizli › Geri koy'u iki istek gönderir (görünür yap, satışa aç)
    const [goster, sat] = await uygula(komut('urun.gorunum', { id: satilmamis, gorunur: true }), komut('urun.satis', { id: satilmamis, satista: true }));
    expect([goster!.durum, sat!.durum]).toEqual(['uygulandi', 'uygulandi']);
    expect(await urun(satilmamis)).toMatchObject({ hidden: false, active: true });
    // Kasanın kendi Kaldır'ı değişmedi: hiç satılmamış ürünü siler, kayıt aynı işlemde
    const sil = await yerelUrun('Yanlış açılan ürün', 1000);
    expect(await h.ok('patron', 'DELETE', `/admin/products/${sil}`)).toEqual({ ok: true, deleted: true });
    expect(await urun(sil)).toBeUndefined();
    expect((await kayitlar('menu.product_delete', sil))[0]!.message).toBe('Patron Yanlış açılan ürün ürününü kaldırdı: hiç satılmamıştı, silindi');
    expect(await h.ok('patron', 'DELETE', `/admin/products/${satilmis}`)).toEqual({ ok: true, deleted: false });
  });

  it('eski sürüm kasa tanımadığı işlemi uygulamaz: sonucu "Bilinmeyen işlem" diye bildirir', async () => {
    // Bu kasanın bilmediği bir tür (eski kasada urun.duzenle de böyle düşer): imzası tutsa da uygulanmaz
    const base = { id: yeniId(), tur: 'urun.sil', veri: { id: urunAdi('Yenilebilir bardak').id }, at: Date.now(), kim: KIM, kurulum: KURULUM, rol: 'sahip' };
    const imza = createHmac('sha256', SECRET).update(imzaMetni(base as never)).digest('base64url');
    const [r] = await uygula({ ...base, ozet: 'Bulutun özeti', imza });
    expect(r).toMatchObject({ durum: 'reddedildi', mesaj: 'Bilinmeyen işlem' });
    expect(await urun(urunAdi('Yenilebilir bardak').id)).toBeTruthy();
  });

  it('yalnız sahip: yöneticinin düzenleme ve kaldırması kasada da reddedilir, ürün değişmez', async () => {
    const id = await yerelUrun('Nargile', 30000);
    const [duz, kal] = await uygula(komut('urun.duzenle', { id, fiyat: 1 }, { kim: YONETICI, rol: 'yonetici' }), komut('urun.kaldir', { id }, { kim: YONETICI, rol: 'yonetici' }));
    expect(duz).toMatchObject({ durum: 'reddedildi', mesaj: KASA_URUNU_YALNIZ_SAHIP });
    expect(kal).toMatchObject({ durum: 'reddedildi', mesaj: KASA_URUNU_YALNIZ_SAHIP });
    expect(await urun(id)).toMatchObject({ price: 30000, hidden: false, active: true });
    expect(await kayitlar('menu.price', id)).toHaveLength(0);
  });

  it('bilerek gizli hizmet ürünü (saatlik oda ücreti) uzaktan düzenlenmez ve kaldırılmaz; kasanın kendi ekranı düzenler', async () => {
    const oda = await yerelUrun('Oda saati', 100000, { isService: true, hidden: true });
    const [duz, kal] = await uygula(komut('urun.duzenle', { id: oda, fiyat: 1 }), komut('urun.kaldir', { id: oda }));
    const NEDEN = 'Gizli hizmet ürünü (saatlik oda ücreti gibi) uzaktan değiştirilmez ve kaldırılmaz; kasada Yönetim › Ürünler’den düzenlenir';
    expect(duz).toMatchObject({ durum: 'reddedildi', mesaj: NEDEN });
    expect(kal).toMatchObject({ durum: 'reddedildi', mesaj: NEDEN });
    expect(await urun(oda)).toMatchObject({ price: 100000, hidden: true, active: true });
    // Kasanın Yönetim › Ürünler'i (aynı uç) bu sınırı taşımaz
    await h.ok('patron', 'PATCH', `/admin/products/${oda}`, { price: 110000 });
    expect((await urun(oda))!.price).toBe(110000);
  });

  it('ad değişince panelin satış satırı aynı kalır: gün paketinde yeniden adlandırmadan önceki ve sonraki satış tek satırda', async () => {
    const id = await yerelUrun('Bilardo saati', 20000);
    const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
    const sat = async () => {
      const o = await tezgah(id);
      await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: o.total });
    };
    await sat();
    const [r] = await uygula(komut('urun.duzenle', { id, ad: 'Bilardo (1 saat)' }));
    expect(r!.durum).toBe('uygulandi');
    expect(await urun(id)).toMatchObject({ name: 'Bilardo (1 saat)', posName: 'BİLARDO SAATİ' });
    expect((await kayitlar('menu.product', id)).at(-1)!.message).toBe(`Uzaktan (${KIM}) Bilardo saati ürününü düzenledi: ad “Bilardo saati” → “Bilardo (1 saat)”; panel satış adı korundu: BİLARDO SAATİ`);
    await sat();
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    const gun = (await h.ok<{ day: { id: string } }>('kasa', 'GET', '/cash/day')).day;
    const satirlar = (buildDayPayload(gun.id) as unknown as { lines: { posName: string; qty: number }[] }).lines.filter((l) => /^BİLARDO/.test(l.posName));
    expect(satirlar).toEqual([expect.objectContaining({ posName: 'BİLARDO SAATİ', qty: 2 })]);
    // lafmaliyet adı doluysa dokunulmaz; kasanın kendi düzenlemesi de aynı kuralla sabitler
    const kendi = await yerelUrun('Dart', 5000, { posName: 'DART OYUNU' });
    await h.ok('patron', 'PATCH', `/admin/products/${kendi}`, { name: 'Dart (tur)' });
    expect(await urun(kendi)).toMatchObject({ name: 'Dart (tur)', posName: 'DART OYUNU' });
    const kasada = await yerelUrun('Tavla', 5000);
    await h.ok('patron', 'PATCH', `/admin/products/${kasada}`, { name: 'Tavla masası', posName: null });
    expect(await urun(kasada)).toMatchObject({ name: 'Tavla masası', posName: 'TAVLA' });
  });

  it('izleyici ve imzası tutmayan komut uygulanmaz', async () => {
    const id = await yerelUrun('Tombala kartı', 5000);
    const [izler] = await uygula(komut('urun.duzenle', { id, fiyat: 6000 }, { kim: 'izler@laffogato.test', rol: 'izleyici' }));
    expect(izler).toMatchObject({ durum: 'reddedildi', mesaj: 'Yalnız görme yetkisi olan üye değişiklik yapamaz' });
    const sahte = { ...komut('urun.kaldir', { id }), imza: 'bozuk' };
    const [imzasiz] = await uygula(sahte);
    expect(imzasiz!.durum).toBe('reddedildi');
    expect(await urun(id)).toMatchObject({ price: 5000, hidden: false, active: true });
  });
  it('Kenya şilini profilli kasada reddin denetim kaydı ve özeti şilinle: "₺" ve lira biçimi yok', async () => {
    const id = await yerelUrun('Kikoy Throw', 526000);
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    try {
      // Uzaktan henüz Türk lirası varsayıp kuruşlu fiyat gönderir: kasa tam şilin ister, ürün değişmez
      const [kurus] = await uygula(komut('urun.duzenle', { id, fiyat: 5260 }));
      expect(kurus!.durum).toBe('reddedildi');
      expect(kurus!.ozet).toBe('Ürün düzenle: Kikoy Throw (fiyat KES\u00a05,260 → 52.60)');
      const red = (await kayitlar('uzaktan.red', kurus!.id)).at(-1)!.message;
      expect(red).toMatch(/^Uzaktan \(sahip@laffogato\.test\) isteği reddedildi: Ürün düzenle: Kikoy Throw \(fiyat KES\u00a05,260 → 52\.60\)\. Neden: /);
      expect(red).not.toMatch(/₺|\bTL\b|5\.260/);
      expect(await urun(id)).toMatchObject({ price: 526000 });
      // Ret yolundaki açılış özeti de (gün açıkken düzeltme kasada başka nedenle reddedilebilir)
      const { komutOzeti } = await import('@shared/kontrol');
      const { ozetParasi } = await import('../server/lib/para');
      expect(komutOzeti('gun.acilis', { gun: 'g', eski: 500000, yeni: 600000, neden: 'Sayım' }, {}, ozetParasi())).toBe('Açılış nakdini düzelt: KES\u00a05,000 → 6,000 (Sayım)');
      expect(komutOzeti('urun.ekle', { ad: 'Kikoy', fiyat: 526000, kategori: 'x', kdv: 16 } as never, {}, ozetParasi())).toBe('Ürün ekle: Kikoy (KES\u00a05,260)');
    } finally {
      paraAyarla(null);
    }
    // Türk lirasında bugünkü yazım (bulutun ve Türkiye kasasının özeti)
    const { komutOzeti } = await import('@shared/kontrol');
    const { ozetParasi } = await import('../server/lib/para');
    expect(ozetParasi()).toBeUndefined();
    expect(komutOzeti('gun.acilis', { gun: 'g', eski: 500000, yeni: 600050, neden: 'Sayım' })).toBe('Açılış nakdini düzelt: 5.000 → 6.000,5 ₺ (Sayım)');
  });
});
