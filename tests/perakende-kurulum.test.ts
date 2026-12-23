import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Mağaza ve yurt dışı kurulumu (KP-12; server/sync/sitesiz-kurulum.ts): yeni kasa (şubesiz, deneme modunda, ilk açılışın
 * kafe tohumuyla) kurulum yanıtında Kenya mağazasının profilini alır. Temizlik profili okur ve AYNI tek işlemde masa
 * yazmaz, tohumun ödeme türlerini Cash, Card, M-Pesa ile değiştirir, profilin oranlarında olmayan ürünü kaldırır, garson ve
 * bar ekranı örnek hesaplarını kapatır. Yarıda kalırsa hiçbir şey değişmez; bir kez yapılır; sonradan gelen profil
 * kurulumu değiştirmez, yöneticiye uyarı düşer. Kafe ve Türkiye kurulumu: tests/profil-kapilari-sabit.test.ts (bayt bayt)
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod'] };
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: [] };
const SUBE = { id: 'nairobi', ad: 'Nairobi' };

let h: Harness;
beforeAll(async () => {
  h = await startApp({}, { branch: null });
});
afterAll(() => h.cleanup());

async function durum() {
  const { db, schema } = await import('../server/db/client');
  return {
    bolum: db.select().from(schema.sections).all().length,
    masa: db.select().from(schema.tables).all().length,
    odeme: db
      .select()
      .from(schema.paymentMethods)
      .all()
      .sort((a, b) => a.sort - b.sort)
      .map((m) => `${m.name}|${m.kind}|${m.zField}`),
    urun: db.select().from(schema.products).all(),
    hesap: db
      .select()
      .from(schema.users)
      .all()
      .map((u) => `${u.name}|${u.active ? 'acik' : 'kapali'}`)
      .sort(),
  };
}

async function kayitlar(action: string) {
  const { db, schema } = await import('../server/db/client');
  return db.select().from(schema.auditLog).all().filter((a) => a.action === action);
}

async function kur(extra: Record<string, unknown> = {}) {
  const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
  return kurulumuUygula({ sube: SUBE, edits: {}, profil: PERAKENDE_KE, ...extra } as never, Date.now());
}

describe('tek işlem: yarıda kalan temizlik hiçbir şeyi değiştirmez', () => {
  it('oranı listede olmayan ürün silinemezse (paket eşlemesine bağlı) ödeme türleri, masalar ve menü olduğu gibi kalır', async () => {
    const { db, schema } = await import('../server/db/client');
    // Tohumdan sonra kasada açılmış %10'luk yerel ürün; bir paket platformu ürününe bağlı (yabancı anahtar silmeyi engeller)
    const kat = db.select().from(schema.categories).get()!;
    db.insert(schema.products).values({ id: 'yerel-10', categoryId: kat.id, name: 'Kahve çekirdeği', price: 50000, kdvRate: 10 }).run();
    db.insert(schema.platformProducts).values({ id: 'pp-1', platform: 'getir', externalId: 'g-1', name: 'Kahve', productId: 'yerel-10', lastSeenAt: 1, createdAt: 1 }).run();
    const once = await durum();
    expect(once.odeme).toHaveLength(9);
    // Yanıtta `site` yok: mağaza şubesi siteye bağlanamaz, temizlik profille yapılır
    await kur();
    const sonra = await durum();
    expect(sonra).toEqual(once);
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toMatchObject({ temizlendi: false });
    expect(sitesizDurumu()?.neden).toMatch(/kaldırılamadı/);
    const uyari = (await kayitlar('kurulum.sitesiz')).at(-1)!;
    expect(uyari.severity).toBe('uyari');
    // Profil uygulandı (kilit yok: gerçek kullanım yok), kasa hâlâ kafe kurulumunda: yöneticiye uyarı
    expect((await kayitlar('kurulum.profil')).length).toBe(1);
    db.delete(schema.platformProducts).where(eq(schema.platformProducts.id, 'pp-1')).run();
  });
});

describe('mağaza kurulumu (Kenya)', () => {
  it('masa yok; ödeme türleri Cash, Card, M-Pesa (veresiye kapalı); profilin oranlarında olmayan ürün yok; garson ve bar ekranı hesapları kapalı', async () => {
    await kur({ site: false, kip: 'panel' });
    const d = await durum();
    expect(d.bolum).toBe(0);
    expect(d.masa).toBe(0);
    expect(d.odeme).toEqual(['Cash|nakit|cash', 'Card|kart|card', 'M-Pesa|mobil|other', 'On account|cari|other']);
    const { db, schema } = await import('../server/db/client');
    expect(db.select().from(schema.paymentMethods).all().filter((m) => !m.active).map((m) => m.name)).toEqual(['On account']);
    // KP-6a'nın açık noktası: kafe tohumunun yerel ürünleri (karaoke saati ve kişi başı, etkinlik ücreti, yenilebilir bardak;
    // %10 ve %20) ve sonradan açılmış %10'luk ürün kalmadı
    expect(d.urun.filter((p) => ![16, 0].includes(p.kdvRate))).toEqual([]);
    expect(d.urun.some((p) => /karaoke|etkinlik|yenilebilir/i.test(p.name))).toBe(false);
    // Açık kalan örnek hesapların adı şubenin dilinde (KP-19; ayrıntısı tests/sitesiz-kurulum.test.ts)
    expect(d.hesap).toEqual(['Bar ekranı|kapali', 'Cashier|acik', 'Garson|kapali', 'Manager|acik', 'Owner|acik']);
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toMatchObject({ temizlendi: true, neden: null, profil: { isTuru: 'perakende', ulke: 'KE' } });
    const kayit = (await kayitlar('kurulum.sitesiz')).at(-1)!;
    expect(kayit.severity).toBe('info');
    expect(kayit.message).toContain('mağaza, KE');
    expect(kayit.message).toContain('masa yok');
    expect(kayit.message).toContain('Cash, Card, M-Pesa');
    // Kurulum profille uyumlu: önceki uyarı kapandı, yenisi yok
    expect((await kayitlar('kurulum.profil')).length).toBe(1);
    const { getSyncState } = await import('../server/lib/settings');
    expect(getSyncState('kurulum.profil-uyari')).toBeNull();
  });

  it('açılış verisi: masa yok, ödeme türleri ve M-Pesa mobil para; giriş ekranında garson ve bar ekranı yok', async () => {
    await h.login('patron', '1897');
    const boot = await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap');
    expect(boot.tables).toEqual([]);
    expect(boot.paymentMethods.map((m) => `${m.name}|${m.kind}|${m.zField}`)).toEqual(['Cash|nakit|cash', 'Card|kart|card', 'M-Pesa|mobil|other']);
    const giris = await h.call<{ name: string }[]>('', 'GET', '/auth/users');
    if (Array.isArray(giris.json)) expect(giris.json.map((u) => u.name)).not.toContain('Garson');
  });

  it('ikinci kez çalışmaz: kasada sonradan açılan ödeme türü ve ürün kalır, denetime yeni kurulum kaydı düşmez', async () => {
    await h.ok('patron', 'POST', '/admin/payment-methods', { name: 'Bank transfer', kind: 'havale', zField: 'other', color: '#7a6a5f', sort: 5 });
    const once = await durum();
    const kayit = (await kayitlar('kurulum.sitesiz')).length;
    await kur({ site: false });
    expect(await durum()).toEqual(once);
    expect((await kayitlar('kurulum.sitesiz')).length).toBe(kayit);
  });

  it('sonradan değişen profil (bağlantı sorusu) masalara ve ödeme türlerine dokunmaz; yöneticiye bir kez uyarı düşer', async () => {
    const once = await durum();
    const { profilYanittanHaber } = await import('../server/sync/panel-profil');
    expect(profilYanittanHaber({ ok: true, profil: KAFE_KE })).toBe('uygulandi');
    expect(await durum()).toEqual(once);
    const uyarilar = await kayitlar('kurulum.profil');
    expect(uyarilar).toHaveLength(2);
    expect(uyarilar.at(-1)).toMatchObject({ severity: 'uyari' });
    expect(uyarilar.at(-1)!.message).toBe('Şube profili kasanın kurulumundan farklı (kurulum: mağaza, KE; şimdi: kafe, KE). Masalar, ödeme türleri ve ürünler değişmedi: masa planı Yönetim › Masa planı’ndan kurulur, ödeme türleri Yönetim › Ödeme türleri’nde düzenlenir');
    // Aynı durum yeniden: uyarı yinelenmez
    expect(profilYanittanHaber({ ok: true, profil: KAFE_KE })).toBe('ayni');
    const { kurulumUyumu } = await import('../server/sync/sitesiz-kurulum');
    expect(kurulumUyumu()).toBe(false);
    expect(await kayitlar('kurulum.profil')).toHaveLength(2);
    // Kurulduğu profile dönünce uyarı kaydı temizlenir
    expect(profilYanittanHaber({ ok: true, profil: PERAKENDE_KE })).toBe('uygulandi');
    const { getSyncState } = await import('../server/lib/settings');
    expect(getSyncState('kurulum.profil-uyari')).toBeNull();
  });
});
