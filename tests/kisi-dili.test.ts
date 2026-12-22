import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { MeDTO } from '@shared/types';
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
