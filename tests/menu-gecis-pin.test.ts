import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, PINS, startApp } from './harness';

/**
 * Menünün kaynağını değiştirmek patronun PIN'iyle (sahibin kararı, 14 Aralık 2026; tasarımın §5.2'si acil geri dönüşü
 * "patron PIN'iyle" ister): "Menüyü tamamen panelden al" ve "Menüyü yine siteden al" işlemi yapan patron olsa da PIN'i
 * yeniden ister; yöneticinin isteğini patronun PIN'i onaylar. Uzaktan'dan yalnız sahibin hesabı geçer. "Menüyü panelden
 * almayı dene" hiçbir şey yazmaz: PIN istemez. PIN denetimi kip denetiminden önce: kip `site` iken doğru PIN'le istek
 * kipin reddine (409) ulaşır
 */
let h: Harness;

beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const UCLAR = ['/sync/panel-menu/gecis', '/sync/panel-menu/geri'] as const;

describe('Menü geçişinde patron PIN’i', () => {
  it('PIN’siz istek reddedilir (patron da olsa), PIN penceresini açtıran kodla; yetki adı gönderilmez', async () => {
    for (const uc of UCLAR) {
      for (const kim of ['patron', 'mudur'] as const) {
        const r = await h.call<{ code: string; error: string; permission?: string }>(kim, 'POST', uc);
        expect(r.status, `${kim} ${uc}`).toBe(403);
        expect(r.json.code).toBe('approval_required');
        expect(r.json.error).toContain('patron PIN');
        expect(r.json.permission).toBeUndefined();
      }
    }
  });

  it('patronun PIN’i geçer (yönetici isterken de); yöneticinin ya da kasiyerin PIN’i, yanlış PIN geçmez', async () => {
    const { resetFailures } = await import('../server/lib/auth');
    // Panel bağlı değil, kip `site`: doğru PIN'le istek kipin reddine (409) ulaşır
    expect((await h.call('patron', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).status).toBe(409);
    expect((await h.call('mudur', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).status).toBe(409);
    expect(await h.call('mudur', 'POST', '/sync/panel-menu/geri', { approverPin: PINS.patron })).toMatchObject({ status: 409, json: { code: 'panel_degil' } });
    for (const pin of [PINS.mudur, PINS.kasa, '0000']) {
      const r = await h.call<{ code: string }>('mudur', 'POST', '/sync/panel-menu/geri', { approverPin: pin });
      expect(r, pin).toMatchObject({ status: 403, json: { code: 'approval_invalid' } });
    }
    resetFailures?.();
    // Yetkisi olmayan (kasiyer) patronun PIN'iyle de geçemez: uç yine `senkron.yonet` ister
    expect((await h.call('kasa', 'POST', '/sync/panel-menu/gecis', { approverPin: PINS.patron })).status).toBe(403);
    // Kuru çalıştırma PIN istemez
    expect((await h.call('patron', 'POST', '/sync/panel-menu/gecis/dene')).json).not.toMatchObject({ code: 'approval_required' });
  });

  it('Uzaktan’dan yalnız sahibin hesabı geçer; Uzaktan yöneticisi reddedilir', async () => {
    const { internalActors, remoteActor } = await import('../server/lib/auth');
    const { createApp } = await import('../server/app');
    const app = createApp();
    const istek = async (rol: 'sahip' | 'yonetici', uc: string) => {
      const req = new Request(`http://kasa.local/api${uc}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      internalActors.set(req, remoteActor('ali@ornek.com', rol));
      try {
        const res = await app.fetch(req);
        return { status: res.status, json: (await res.json()) as { code?: string } };
      } finally {
        internalActors.delete(req);
      }
    };
    expect((await istek('sahip', '/sync/panel-menu/gecis')).status).toBe(409);
    expect(await istek('sahip', '/sync/panel-menu/geri')).toMatchObject({ status: 409, json: { code: 'panel_degil' } });
    for (const uc of UCLAR) expect(await istek('yonetici', uc)).toMatchObject({ status: 403, json: { code: 'patron_gerekir' } });
  });
});
