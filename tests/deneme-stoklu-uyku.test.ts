import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STOK_BELGE_SEVIYESI, STOK_DEVIR_SEVIYESI } from '@shared/stok-belgesi';
import type { DenemeStatusDTO, DenemeStokOnizlemeDTO } from '@shared/types';
import { PINS } from './harness';
import { STOKSUZ, type StokluKasa, stokluKasa, YENI_PIN } from './stoklu-kasa';

/**
 * Denemeyi stoğu koruyarak bitirme, kasa seviye 4'ü bilirken panel seviye 3'te kalmışsa (tests/deneme-stoklu.test.ts panelin
 * seviye 4'ünü sınar). Stok belgesi olan mağazada yeni yol ve gün silme `panel_eski`, eski istek `sayfa_eski` der ve hiçbir
 * satır değişmez; panele giden gövdeler seviye 3'tedir. Belgesi olmayan mağaza panel seviyesi aranmadan biter. Stoğu olmayan
 * kasada yol kapalıdır, yanıtlar kafedeki gibi
 */
const YOL = '/admin/deneme/bitir-stoklu';
let k: StokluKasa;
let sifirla: () => void;
beforeAll(async () => {
  k = await stokluKasa();
  sifirla = k.kaydet();
}, 60_000);
afterAll(() => k?.cleanup());
beforeEach(async () => {
  sifirla();
  k.panel.v = 3;
  await k.soru();
  k.panel.istekler = [];
});
const onizle = () => k.h.call<DenemeStokOnizlemeDTO & { code: string }>('patron', 'GET', YOL);
const bitir = (g: Record<string, unknown> = {}) => k.h.call<{ code: string; error: string; already: boolean; stok: unknown }>('patron', 'POST', YOL, { pin: PINS.patron, newPin: YENI_PIN, gordum: true, ...g });
async function ret(istek: () => Promise<{ status: number; json: { code: string } }>, code: string) {
  const once = [k.goruntu(), k.yedekler()];
  const r = await istek();
  expect([r.status, r.json.code]).toEqual([409, code]);
  expect([k.goruntu(), k.yedekler()]).toEqual(once);
}

describe('panel seviye 3: konuşulan seviye 3', () => {
  it('belgesi olan mağaza: yeni yol ve gün silme panel_eski, eski istek sayfa_eski; hiçbir satır değişmez, devir istekleri gitmez', async () => {
    expect([STOK_BELGE_SEVIYESI, STOK_DEVIR_SEVIYESI]).toEqual([4, 4]);
    await k.gunAc();
    await k.fis(1, 'mal_kabul', [[3, 20]]);
    await k.satis([[3, 2]]);
    await k.say(11, [[3, 20]]);
    // Açık gün varken de: boşuna gün sonu aldırılmaz
    await ret(() => bitir({ parmak: 'x' }), 'panel_eski');
    // Durum engeli gün açıkken de söyler: pencere gün sonu istemez
    expect(await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme')).toMatchObject({ dayOpen: true, stokEngel: 'panel_eski', stokSilinebilir: true });
    const gun = await k.gunKapat();
    await ret(() => bitir(), 'panel_eski');
    await ret(() => bitir({ parmak: 'x' }), 'panel_eski');
    await ret(onizle, 'panel_eski');
    await ret(() => k.h.call('patron', 'GET', `${YOL}.csv`), 'panel_eski');
    await ret(() => k.h.call('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: YENI_PIN }), 'sayfa_eski');
    await ret(() => k.h.call('patron', 'POST', `/cash/days/${gun.id}/delete`, { confirmDate: gun.date }), 'panel_eski');
    expect(await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme')).toMatchObject({ bitirilemez: 'stok_korunuyor', stokKorunur: true });
    // Panele devir mesajı yazılmadı, gönderilmedi
    await k.gonder();
    expect(k.giden('gecis')).toEqual([]);
    expect(k.panel.istekler.filter((i) => i.yol === 'stok/uygulananlar')).toEqual([]);
    const govdeler = k.panel.istekler.filter((i) => i.yol.startsWith('stok/') && i.body).map((i) => i.body!.v);
    expect(govdeler.length).toBeGreaterThan(0);
    expect(new Set([...govdeler, ...k.panel.istekler.filter((i) => i.yol === 'stok/belgeler').map((i) => Number(i.q.get('v')))])).toEqual(new Set([3]));
    // Panel güncellenince yol kendiliğinden açılır
    k.panel.v = 4;
    await k.soru();
    expect((await onizle()).status).toBe(200);
    expect('stokEngel' in (await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme'))).toBe(false);
  });

  it('belgesi olmayan stoklu mağaza yeni yolla biter: satışlar silinir, müşteri kalır, panele deneme bitti özeti gider', async () => {
    await k.gunAc();
    await k.h.ok('kasa', 'POST', '/customers', { name: 'Örnek Müşteri', phone: '0700000001' });
    await k.satis([[3, 2]]);
    expect(k.bakiye(3)).toBe(-2);
    await k.gunKapat();
    const o = await onizle();
    expect(o.json).toMatchObject({ kalan: { sayim: 0, malKabul: 0, urun: 0, musteri: 1 }, silinen: { satis: 1, gun: 1 }, listeGorulmeli: false });
    const r = await bitir({ parmak: o.json.parmak });
    expect([r.status, r.json.already]).toEqual([200, false]);
    expect([k.goruntu().orders, k.goruntu().stock_moves, k.goruntu().customers!.length]).toEqual([[], [], 1]);
    expect(k.bakiye(3)).toBe(0);
    expect(k.ayar.getSettings().liveSince).not.toBeNull();
    await k.soru();
    await k.gonder();
    expect(k.giden('gecis')).toEqual([]);
    expect(k.giden('ozet').at(-1)).toMatchObject({ v: 3, egitim: false, neden: 'deneme_bitti' });
  });

  it.each([
    ['gerçek gün kalır', false, -2],
    ['gerçek gün önce elle silinmiş', true, 0],
  ])('belgesi olmayan stoklu mağazada deneme kipi elle kapatılmışsa panele gerçek bakiyeler gider: %s', async (_ad, silinir, kalan) => {
    await k.gunAc();
    await k.satis([[3, 5]]);
    await k.gunKapat();
    k.ertesiGun();
    await k.h.ok('patron', 'PUT', '/admin/settings', { demoMode: false, okcProvider: 'kapali' });
    await k.gunAc();
    await k.satis([[3, 2]]);
    const gun = await k.gunKapat();
    if (silinir) await k.h.ok('patron', 'POST', `/cash/days/${gun.id}/delete`, { confirmDate: gun.date });
    const o = (await onizle()).json;
    expect((await bitir({ parmak: o.parmak })).status).toBe(200);
    expect(k.bakiye(3)).toBe(kalan);
    await k.soru();
    await k.gonder();
    // Deneme satışlarını da sayan önceki gerçek özetin yerine geçer
    expect(k.giden('ozet').at(-1)).toMatchObject({ v: 3, egitim: false, neden: 'belge', bakiyeler: expect.arrayContaining([[3, kalan]]) });
  });

  it('korunacak stoğu olmayan kasa: yeni yol stok_yok, durumda yeni alan yok, eski yol bitirir', async () => {
    await k.profiliKur(STOKSUZ);
    await ret(() => bitir(), 'stok_yok');
    await ret(onizle, 'stok_yok');
    const d = await k.h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
    expect('stokKorunur' in d || 'bitirilemez' in d).toBe(false);
    expect((await k.h.call('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: YENI_PIN })).status).toBe(200);
    // Bitmiş denemede yeni yol da hiçbir şey yapmaz
    await k.h.login('patron', YENI_PIN);
    expect((await bitir({ pin: YENI_PIN })).json.already).toBe(true);
    await k.h.call('patron', 'GET', YOL).then((r) => expect((r.json as { code: string }).code).toBe('already_live'));
  });
});
