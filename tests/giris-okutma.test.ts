import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, startApp } from './harness';

/**
 * Giriş ekranında okutulan barkod PIN denemesi sayılmasın: oturumsuz giriş ekranı kasanın mağaza olduğunu GET /auth/users
 * yanıtının `okuyucu` alanından öğrenir. Alan yalnız mağaza profilinde gider; kafede yanıt bayt bayt eskisi. Ekranın
 * davranışı tests/giris-okutma-ekran.test.ts, tarayıcıda e2e/perakende.mjs
 */

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: [] };
/** Yanıt metni (alan sırası dahil) */
const girisYaniti = async () => JSON.stringify(await h.ok('', 'GET', '/auth/users'));
const uygula = async (profil: unknown) => {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(profil));
};

/** Alanın eklenmesinden önceki yanıt: kişiler, işletme adı, örnek PIN'ler; bu sırayla, başka alan yok */
async function eskiYanit() {
  const { asc, eq } = await import('drizzle-orm');
  const { db, schema } = await import('../server/db/client');
  const { getSettings } = await import('../server/lib/settings');
  const { DEMO_USERS } = await import('../server/db/seed');
  const s = getSettings();
  return JSON.stringify({
    users: db
      .select({ id: schema.users.id, name: schema.users.name, role: schema.users.role, color: schema.users.color })
      .from(schema.users)
      .where(eq(schema.users.active, true))
      .orderBy(asc(schema.users.name))
      .all(),
    businessName: s.businessName,
    demoPins: s.demoMode ? DEMO_USERS.map((u) => ({ name: u.name, pin: u.pin })) : null,
  });
}

describe('GET /auth/users', () => {
  it('kafede yanıt bayt bayt eskisi: `okuyucu` alanı yok', async () => {
    const yanit = await girisYaniti();
    expect(yanit).toBe(await eskiYanit());
    expect(Object.keys(JSON.parse(yanit))).toEqual(['users', 'businessName', 'demoPins']);
  });

  it('mağazada `okuyucu: true`; profil kafeye dönünce (Türkiye dışında da) alan kalkar', async () => {
    await uygula(MAGAZA_PROFILI);
    const magaza = await h.ok<Record<string, unknown>>('', 'GET', '/auth/users');
    // İki profilin dili İngilizce: sondaki `dil` giriş ekranının dilidir (KS04, tests/ekran-dili.test.ts)
    expect(Object.keys(magaza)).toEqual(['users', 'businessName', 'demoPins', 'okuyucu', 'dil']);
    expect(magaza.okuyucu).toBe(true);
    await uygula(KAFE_KE);
    expect(Object.keys(JSON.parse(await girisYaniti()))).toEqual(['users', 'businessName', 'demoPins', 'dil']);
  });
});
