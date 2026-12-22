import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MeDTO, OrderDTO } from '@shared/types';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, startApp } from './harness';

/**
 * Kişinin dili gelmeden önceki yanıtlar bayt bayt aynı (kafeler): kimse dil seçmemişken giriş, oturum ve açılış verisinin
 * kişisi eski alanlarıyla döner. Şubenin metni de kişiden etkilenmez: WhatsApp gün sonu metni İngilizce gören müdürde de
 * Türkçe şubede Türkçe, Türkçe gören müdürde de İngilizce mağazada İngilizcedir
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const satir = async (rol: 'kasiyer' | 'mudur') => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  return db.select().from(schema.users).where(eq(schema.users.role, rol)).get()!;
};
const dilYaz = async (rol: 'kasiyer' | 'mudur', dil: 'tr' | 'en' | null) => {
  const { db, schema } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  db.update(schema.users).set({ dil }).where(eq(schema.users.role, rol)).run();
};

describe('dil seçmemiş kişi', () => {
  it('girişin, /auth/me’nin ve açılış verisinin kişisi eski alanlarıyla, aynı sırayla', async () => {
    const u = await satir('kasiyer');
    const me = await h.ok<MeDTO>('kasa', 'GET', '/auth/me');
    const eski = JSON.stringify({ id: u.id, name: u.name, role: u.role, color: u.color, permissions: me.permissions, maxDiscountPct: u.maxDiscountPct });
    expect(me.permissions.length).toBeGreaterThan(5);
    expect(JSON.stringify(me)).toBe(eski);
    const giris = await h.ok<{ token: string; me: MeDTO }>('', 'POST', '/auth/login', { pin: '1111' });
    expect(Object.keys(giris)).toEqual(['token', 'me']);
    expect(JSON.stringify(giris.me)).toBe(eski);
    expect(JSON.stringify((await h.ok<{ me: MeDTO }>('kasa', 'GET', '/bootstrap')).me)).toBe(eski);
  });

  it('Yönetim › Personel listesinde dil alanı yok', async () => {
    for (const u of await h.ok<Record<string, unknown>[]>('patron', 'GET', '/admin/users')) expect(Object.keys(u), String(u.name)).toEqual(['id', 'name', 'role', 'color', 'active', 'permGrant', 'permRevoke', 'maxDiscountPct', 'lastLoginAt', 'staffRef']);
  });
});

describe('WhatsApp gün sonu metni şubenin dilinde', () => {
  it('kişinin dili metni değiştirmez: Türkçe kafede ve İngilizce mağazada', async () => {
    const gun = await h.ok<{ id: string }>('mudur', 'POST', '/cash/day/open', { openingCash: 0 });
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('mudur', 'POST', `/orders/${o.id}/cancel`, { reason: 'Vazgeçti' });
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: 0 });
    const metin = async () => (await h.ok<{ text: string }>('mudur', 'GET', `/cash/days/${gun.id}/whatsapp`)).text;
    const kafe = await metin();
    expect(kafe).toMatch(/· Gün sonu kasa raporu KR-\d{8}/);
    await dilYaz('mudur', 'en');
    expect(await metin()).toBe(kafe);

    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(MAGAZA_PROFILI));
    const magaza = await metin();
    expect(magaza).not.toMatch(/Gün sonu|Kasa \(nakit\)/);
    for (const dil of ['tr', null] as const) {
      await dilYaz('mudur', dil);
      expect(await metin()).toBe(magaza);
    }
  });
});
