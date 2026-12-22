import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { en } from '@shared/dil';
import type { MeDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, startApp } from './harness';

/**
 * Kişinin ekran dili (`users.dil`): boşsa hiçbir yanıtta alan yok ve ekran bugünkü gibi cihazın ya da şubenin dilinde;
 * doluysa kişinin kendi yanıtlarında (`me.dil`) gelir. Boş kişinin yanıtlarının kilidi: tests/kisi-dili-kafe-sabit.test.ts.
 * Fişin ve müşteriye görünen metnin kişiden etkilenmediği: tests/kisi-dili-kagit-sabit.test.ts
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const kisi = async (rol: 'kasiyer' | 'mudur' | 'patron' | 'garson') => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.users).where(eq(schema.users.role, rol)).get()!;
};
const dilYaz = async (id: string, dil: 'tr' | 'en' | null) => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.update(schema.users).set({ dil }).where(eq(schema.users.id, id)).run();
};
const herkesBos = async () => {
  const { db, schema } = await import('../server/db/client');
  db.update(schema.users).set({ dil: null }).run();
};
afterEach(herkesBos);

describe('kayıt ve oturum', () => {
  it('göçten sonra herkesin dili boş', async () => {
    const { db, schema } = await import('../server/db/client');
    const satirlar = db.select({ dil: schema.users.dil }).from(schema.users).all();
    expect(satirlar.length).toBeGreaterThan(3);
    for (const s of satirlar) expect(s.dil).toBeNull();
  });

  it('dili olan kişinin girişi, /auth/me ve açılış verisi `dil` taşır; başkasınınki taşımaz', async () => {
    const kasa = await kisi('kasiyer');
    await dilYaz(kasa.id, 'en');
    const giris = await h.ok<{ me: MeDTO }>('', 'POST', '/auth/login', { pin: '1111' });
    expect(giris.me.dil).toBe('en');
    // Oturum önceden açıktı: kişi her istekte kaydından okunur, yeniden giriş gerekmez
    expect((await h.ok<MeDTO>('kasa', 'GET', '/auth/me')).dil).toBe('en');
    expect((await h.ok<{ me: MeDTO }>('kasa', 'GET', '/bootstrap')).me.dil).toBe('en');
    expect('dil' in (await h.ok<MeDTO>('mudur', 'GET', '/auth/me'))).toBe(false);
    // Türkçeyi seçen kişi de seçmiş sayılır (cihazı ya da şubesi İngilizce olabilir)
    await dilYaz(kasa.id, 'tr');
    expect((await h.ok<MeDTO>('kasa', 'GET', '/auth/me')).dil).toBe('tr');
  });

  it('bilinmeyen dil (elle değişmiş kayıt) yok sayılır', async () => {
    const kasa = await kisi('kasiyer');
    await dilYaz(kasa.id, 'de' as never);
    expect('dil' in (await h.ok<MeDTO>('kasa', 'GET', '/auth/me'))).toBe(false);
  });

  it('PIN’den önce kimsenin dili söylenmez: giriş ekranının yanıtı aynı', async () => {
    const once = JSON.stringify(await h.ok('', 'GET', '/auth/users'));
    await dilYaz((await kisi('kasiyer')).id, 'en');
    expect(JSON.stringify(await h.ok('', 'GET', '/auth/users'))).toBe(once);
  });
});

const denetim = async () => {
  const { db, schema } = await import('../server/db/client');
  const { desc, eq } = await import('drizzle-orm');
  return db.select({ message: schema.auditLog.message }).from(schema.auditLog).where(eq(schema.auditLog.action, 'user.update')).orderBy(desc(schema.auditLog.at), desc(schema.auditLog.id)).all().map((r) => r.message);
};

describe('PATCH /auth/me/dil: kişi kendi dilini seçer', () => {
  it('yetki istemez; kişisi döner, sonraki yanıtlar o dilde; null seçimi kaldırır', async () => {
    const en = await h.ok<MeDTO>('garson', 'PATCH', '/auth/me/dil', { dil: 'en' });
    expect(en.dil).toBe('en');
    expect(en).toEqual(await h.ok<MeDTO>('garson', 'GET', '/auth/me'));
    expect((await kisi('garson')).dil).toBe('en');
    // Yalnız kendisi değişir
    expect((await kisi('kasiyer')).dil).toBeNull();
    const bos = await h.ok<MeDTO>('garson', 'PATCH', '/auth/me/dil', { dil: null });
    expect('dil' in bos).toBe(false);
    expect((await kisi('garson')).dil).toBeNull();
  });

  it('oturum ister; bilinmeyen dil, eksik ve fazla alan yazılmaz', async () => {
    expect((await h.call('', 'PATCH', '/auth/me/dil', { dil: 'en' })).status).toBe(401);
    for (const govde of [{ dil: 'de' }, {}, { dil: 'en', role: 'patron' }, { dil: 'en', id: (await kisi('patron')).id }]) expect((await h.call('garson', 'PATCH', '/auth/me/dil', govde)).status, JSON.stringify(govde)).toBe(422);
    expect((await kisi('garson')).dil).toBeNull();
    expect((await kisi('patron')).dil).toBeNull();
  });

  it('açık ekranlara haber verir (`users`); oturumlar açık kalır', async () => {
    const { bus } = await import('../server/lib/events');
    const olaylar: { topic: string }[] = [];
    const dinle = (e: { topic: string }) => void olaylar.push(e);
    bus.on('event', dinle);
    await h.ok('kasa', 'PATCH', '/auth/me/dil', { dil: 'en' });
    bus.off('event', dinle);
    expect(olaylar.filter((e) => e.topic === 'users')).toHaveLength(1);
    expect((await h.call('kasa', 'GET', '/auth/me')).status).toBe(200);
  });
});

describe('Yönetim › Personel: kişinin dili', () => {
  it('personel yetkilisi seçer ve kaldırır; liste dili yalnız seçilmişse taşır; denetim kaydı söyler', async () => {
    const garson = await kisi('garson');
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { dil: 'en' });
    expect((await kisi('garson')).dil).toBe('en');
    expect((await denetim())[0]).toMatch(new RegExp(` ${garson.name} hesabını güncelledi \\(ekran dili: English\\)$`));
    const liste = await h.ok<{ id: string; dil?: string }[]>('patron', 'GET', '/admin/users');
    expect(liste.find((u) => u.id === garson.id)!.dil).toBe('en');
    expect(liste.filter((u) => 'dil' in u)).toHaveLength(1);
    // Oturum yalnız yetki ya da PIN değişince kapanır
    expect((await h.ok<MeDTO>('garson', 'GET', '/auth/me')).dil).toBe('en');
    // Gönderilmeyen dil değişmez; aynı dil denetim kaydını değiştirmez
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { name: garson.name });
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { name: garson.name, dil: 'en' });
    expect((await kisi('garson')).dil).toBe('en');
    expect((await denetim())[0]).toMatch(/hesabını güncelledi$/);
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { dil: null });
    expect((await kisi('garson')).dil).toBeNull();
    expect((await denetim())[0]).toMatch(/hesabını güncelledi \(ekran dili: varsayılan\)$/);
  });

  it('çekmecenin gönderdiği tam gövdede yalnız dil değişince oturum açık kalır; rol, yetki ya da PIN gerçekten değişince kapanır', async () => {
    // Çekmece (src/pages/admin/UsersAdmin.tsx `save`) her kayıtta rolü, yetkileri ve durumu da gönderir
    const kaydet = async (rol: 'garson' | 'patron', fark: Record<string, unknown>) => {
      const { name, role, color, maxDiscountPct, permGrant, permRevoke, active } = await kisi(rol);
      const id = (await kisi(rol)).id;
      await h.ok('patron', 'PATCH', `/admin/users/${id}`, { name, role, color, maxDiscountPct, permGrant, permRevoke, active, ...fark });
      return (await h.call(rol, 'GET', '/auth/me')).status;
    };
    expect(await kaydet('garson', { dil: 'en' })).toBe(200);
    expect(await kaydet('patron', { dil: 'en' })).toBe(200);
    expect(await kaydet('garson', { name: 'Örnek Garson', color: '#112233' })).toBe(200);
    expect(await kaydet('garson', { permGrant: ['odeme.al', 'rapor.gor'] })).toBe(401);
    await h.login('garson', '2222');
    // Aynı yetkiler başka sırada: değişiklik değil
    expect(await kaydet('garson', { permGrant: ['rapor.gor', 'odeme.al'], dil: null })).toBe(200);
    for (const fark of [{ permGrant: ['rapor.gor'] }, { permGrant: [], permRevoke: ['masa.islem'] }, { permRevoke: [] }, { pin: '864209' }]) {
      expect(await kaydet('garson', fark), JSON.stringify(fark)).toBe(401);
      await h.login('garson', 'pin' in fark ? '864209' : '2222');
    }
    const garson = await kisi('garson');
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { role: 'kurye' });
    expect((await h.call('garson', 'GET', '/auth/me')).status).toBe(401);
    await h.ok('patron', 'PATCH', `/admin/users/${garson.id}`, { role: 'garson' });
    await h.login('garson', '864209');
    expect(await kaydet('garson', { active: false })).toBe(401);
    expect(await kaydet('garson', { active: true })).toBe(401);
    await h.login('garson', '864209');
  });

  it('yetkisiz kişi başkasının dilini değiştiremez; bilinmeyen dil yazılmaz', async () => {
    const garson = await kisi('garson');
    expect((await h.call('mudur', 'PATCH', `/admin/users/${garson.id}`, { dil: 'en' })).status).toBe(403);
    expect((await h.call('patron', 'PATCH', `/admin/users/${garson.id}`, { dil: 'fr' })).status).toBe(422);
    expect((await kisi('garson')).dil).toBeNull();
  });

  it('yeni kişi diliyle eklenir; verilmezse boş', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const oku = (id: string) => db.select().from(schema.users).where(eq(schema.users.id, id)).get()!.dil;
    const a = await h.ok<{ id: string }>('patron', 'POST', '/admin/users', { name: 'Deneme A', role: 'garson', pin: '864201', dil: 'en' });
    const b = await h.ok<{ id: string }>('patron', 'POST', '/admin/users', { name: 'Deneme B', role: 'garson', pin: '864202' });
    expect([oku(a.id), oku(b.id)]).toEqual(['en', null]);
  });
});

describe('hata iletisinin sözlük anahtarı kişiye göre', () => {
  // Araya giren kişi önemli: aynı istek, aynı şube, kişinin dili değişir
  const ret = async (who: string) => {
    const r = await h.call<Record<string, unknown>>(who, 'POST', '/orders', { type: 'tezgah' });
    expect(r.status).toBe(409);
    return JSON.stringify(r.json);
  };
  const ESKI = '{"error":"Gün açılmamış. Kasa ekranından günü açın","code":"day_closed"}';

  it('Türkçe şubede Türkçe gören ya da dil seçmemiş kişinin gövdesi eskisinin aynısı', async () => {
    expect(await ret('kasa')).toBe(ESKI);
    await dilYaz((await kisi('kasiyer')).id, 'tr');
    expect(await ret('kasa')).toBe(ESKI);
  });

  it('Türkçe şubede İngilizce gören kişiye anahtar gider: iletisi İngilizce, başkasınınki Türkçe kalır', async () => {
    const { ApiError, errorMessage } = await import('../src/lib/api');
    await dilYaz((await kisi('kasiyer')).id, 'en');
    const govde = await ret('kasa');
    expect(govde).toBe('{"error":"Gün açılmamış. Kasa ekranından günü açın","code":"day_closed","anahtar":"hata.gunAcilmamis"}');
    const veri = JSON.parse(govde) as { error: string; code: string };
    const e = new ApiError(409, veri.error, veri.code, veri);
    expect(errorMessage(e, 'en')).toBe(en['hata.gunAcilmamis']);
    expect(errorMessage(e, 'tr')).toBe('Gün açılmamış. Kasa ekranından günü açın');
    expect(await ret('mudur')).toBe(ESKI);
    // Değerli ileti (doğrulama hatası) değerleriyle
    const gecersiz = await h.call<Record<string, unknown>>('kasa', 'PATCH', '/auth/me/dil', { dil: 'de' });
    expect(gecersiz.json).toMatchObject({ code: 'validation', anahtar: 'hata.validation.alan', degerler: { alan: 'dil' } });
  });

  it('oturumsuz istekte yalnız şubenin dili: gövde aynı', async () => {
    await dilYaz((await kisi('kasiyer')).id, 'en');
    const r = await h.call<Record<string, unknown>>('', 'POST', '/auth/login', { pin: 1111 });
    expect(r.status).toBe(422);
    expect(Object.keys(r.json)).toEqual(['error', 'code']);
  });

  it('dili İngilizce şubede anahtar herkese gider, kişi Türkçe görse de (bugünkü gibi)', async () => {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    await dilYaz((await kisi('kasiyer')).id, 'tr');
    expect(JSON.parse(await ret('kasa'))).toMatchObject({ code: 'day_closed', anahtar: 'hata.gunAcilmamis' });
  });
});
