import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { STOK_BELGE_SEVIYESI, STOK_DEVIR_SEVIYESI, type StokBelgeDurumuDTO } from '@shared/stok-belgesi';
import { PINS } from './harness';
import { STOKSUZ, type StokluKasa, stokluKasa } from './stoklu-kasa';

/**
 * Eksik stok belgelerini geri getirme, konuşulan seviye 4'ün altındayken (kasa ya da panel henüz bilmiyor;
 * tests/stok-geri-getir.test.ts seviye 4'tekini sınar): liste kapalı döner, panele yeni istek gitmez, hiçbir satır değişmez, kart bugünkü gibi. Stoğu olmayan
 * kasada uç kapalıdır
 */
const YOL = '/stock/geri-getir';
let k: StokluKasa;
let sifirla: () => void;
beforeAll(async () => {
  k = await stokluKasa();
  sifirla = k.kaydet();
}, 60_000);
afterAll(() => k?.cleanup());
beforeEach(async () => {
  sifirla();
  await k.soru();
  k.panel.istekler = [];
});

/** Panelin duyurduğu seviyeler: kasa 4'ü bilene kadar panelin 4'ü de bir şey açmaz */
const PANEL_SEVIYELERI = STOK_BELGE_SEVIYESI < STOK_DEVIR_SEVIYESI ? [3, 4] : [3];
async function panelSeviyesi(v: number) {
  k.panel.v = v;
  k.panel.isaret++;
  await k.soru();
  k.panel.istekler = [];
}

it.each(PANEL_SEVIYELERI)('panel seviye %i: liste kapalı, geri getirme reddedilir; istek, yedek ve satır yok', async (v) => {
  await panelSeviyesi(v);
  await k.fis(1, 'mal_kabul', [[3, 10]]);
  k.panel.arsiv = [{ id: 9, tur: 'mal_kabul', durum: 'uygulandi', egitim: false }];
  k.panel.istekler = [];
  const once = [k.goruntu(), k.yedekler()];
  expect(await k.h.ok('patron', 'GET', YOL)).toEqual({ acik: false, belgeler: [], onarim: 0, kararsiz: 0, onarilamayan: 0, depoVar: false });
  const onizleme = await k.h.call<{ code: string }>('patron', 'POST', `${YOL}/onizle`, { belgeler: [9] });
  const getir = await k.h.call<{ code: string }>('patron', 'POST', YOL, { pin: PINS.patron, belgeler: [9], parmak: 'x', gordum: true });
  expect([onizleme.status, onizleme.json.code, getir.status, getir.json.code]).toEqual([409, 'geri_kapali', 409, 'geri_kapali']);
  expect([k.goruntu(), k.yedekler()]).toEqual(once);
  expect(k.panel.istekler).toEqual([]);
});

it.each(PANEL_SEVIYELERI)('panel seviye %i: bağlantı sorusu ve düğme arşive gitmez, kartın yanıtı bugünkü gibi', async (v) => {
  await panelSeviyesi(v);
  await k.fis(1, 'mal_kabul', [[3, 10]]);
  const d = await k.h.ok<StokBelgeDurumuDTO>('patron', 'POST', '/stock/belgeler/al');
  expect(d).not.toHaveProperty('eksik');
  expect(k.panel.istekler.filter((i) => i.yol === 'stok/uygulananlar')).toEqual([]);
});

it('stoğu olmayan mağazada uç kapalı', async () => {
  await k.profiliKur(STOKSUZ);
  for (const r of [await k.h.call<{ code: string }>('patron', 'GET', YOL), await k.h.call<{ code: string }>('patron', 'POST', YOL, { pin: PINS.patron, belgeler: [], parmak: '' })]) expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
});
