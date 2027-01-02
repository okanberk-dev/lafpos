import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { OrderDTO } from '@shared/types';
import { DK, type Istek, KISA_SORU, type KesintiKasasi, kesintiKasasi, magazaYap, SAAT } from './sahte-kesinti';

/**
 * Panel kesintisi yaşamamış kasanın iki günü: gerçek zamanlayıcılar, sahte saat (bağlantı sorusu, gün sonu, mal girişi, eski
 * bir günün elle yeniden gönderimi; ardından mağaza profiliyle bir gün: stok belgesi listesi ve stok özeti). Panele giden isteklerin sayısı,
 * sırası, anı ve sonucu dosyayla aynıdır; Uzaktan'a gidenler yalnız sayılır (özetin itildiği an gerçek sıkıştırmanın
 * süresine bağlıdır: yüklü bilgisayarda bir eksik ya da bir fazla çıkabilir). Dosya (tests/fixtures/panel-normal-gun.golden.json) panel dönüşü ve gün sırası gelmeden ÖNCEKİ
 * kodla üretildi: kesintisiz kasanın istekleri o işle değişmedi. Sonradan bilerek değişen: mağazanın iki belge listesi kısa
 * stok sorusuyla gelir (ilki ilk bağlantı sorusundan önce, ikincisi on dakika yerine bir dakikada). Mağazanın kısa stok soruları dosyaya yazılmaz, sayılır. Yalnız bilerek
 * yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/panel-normal-gun.test.ts
 */
const DOSYA = new URL('./fixtures/panel-normal-gun.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';
/** 1 Aralık 2026 Salı 08:00 (İstanbul) */
const BASLA = Date.parse('2026-12-01T08:00:00+03:00');

let k: KesintiKasasi;
beforeAll(async () => {
  k = await kesintiKasasi(BASLA);
}, 60_000);
afterAll(() => k?.kapat());

it('kafenin iki, mağazanın bir normal gününde panele giden istekleri: aynı sayı, aynı sıra, aynı anlar', async () => {
  const { h, panel, ilerle } = k;
  const urun = h.boot.products.find((p) => p.name === 'Latte')!;
  const nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!;
  k.baslat();
  const gunler: string[] = [];
  let kasada = 50_000;
  for (let g = 0; g < 2; g++) {
    await ilerle(BASLA + g * 24 * SAAT + SAAT - Date.now());
    gunler.push((await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: kasada })).id);
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const dolu = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: [{ productId: urun.id, qty: 2 }] });
    await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: nakit.id, amount: dolu.total });
    await ilerle(3 * SAAT);
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    await h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/giris', { anahtar: `ornek-giris-anahtari-000${g}`, kalemler: [{ malzeme: 12, miktar: 3, birim: 'LT', carpan: 1000 }] });
    await ilerle(11 * SAAT + 7 * DK);
    const x = await h.ok<{ summary: { expectedCash: number } }>('mudur', 'GET', '/cash/day');
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.summary.expectedCash });
    kasada = x.summary.expectedCash;
    await ilerle(30 * DK);
  }
  // Eski günün elle yeniden gönderimi: yalnız o gün, hemen
  await h.ok('patron', 'POST', `/sync/lafmaliyet/gun/${gunler[0]!}/push`);
  await ilerle(2 * SAAT);

  // Aynı kasa mağaza profiliyle bir gün: stok belgesi listesi işaret değişince bir kez, gün sonunda bir stok özeti
  k.durdur();
  await magazaYap();
  panel.ek = { stok: { isaret: '1', v: 1 } };
  await ilerle(BASLA + 48 * SAAT + SAAT - Date.now());
  const magaza = panel.istekler.length;
  k.baslat();
  await h.ok('mudur', 'POST', '/cash/day/open', { openingCash: kasada });
  await ilerle(2 * SAAT);
  panel.ek = { stok: { isaret: '2', v: 1 } };
  await ilerle(2 * SAAT);
  await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: kasada });
  await ilerle(SAAT);

  const saat = (at: number) => {
    const dk = Math.floor((at - BASLA) / DK);
    return `${Math.floor(dk / 60)}:${String(dk % 60).padStart(2, '0')}`;
  };
  const satir = (i: Istek) => `${saat(i.at)} ${i.method} ${i.yol}${i.gun ? ` ${i.gun}` : ''} ${i.durum}`;
  const sayi: Record<string, number> = {};
  for (const u of panel.uzaktan) sayi[u] = (sayi[u] ?? 0) + 1;
  // Kısa stok sorusu (server/sync/stok-sinyali.ts): kafede hiç; mağazada gün açıkken panelin dediği gibi dakikada bir, kapanınca hiç
  const kisa = panel.giden(KISA_SORU);
  const kapanis = panel.giden('/api/panel/pos/stok/ozet').at(-1)!.at;
  expect(panel.istekler.slice(0, magaza).filter((i) => i.yol === KISA_SORU)).toEqual([]);
  expect(Math.abs(kisa.length - 240)).toBeLessThanOrEqual(1);
  expect(kisa.filter((i) => i.at > kapanis)).toEqual([]);
  const metin = `${JSON.stringify({ kafe: panel.istekler.slice(0, magaza).map(satir), magaza: panel.istekler.slice(magaza).filter((i) => i.yol !== KISA_SORU).map(satir), uzaktan: sayi, bildirim: panel.bildirimler.length }, null, 1)}\n`;
  if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
  const { uzaktan: beklenen, ...dosya } = JSON.parse(readFileSync(DOSYA, 'utf8')) as { uzaktan: Record<string, number> };
  const { uzaktan, ...simdi } = JSON.parse(metin) as { uzaktan: Record<string, number> };
  expect(simdi).toEqual(dosya);
  expect(Object.keys(uzaktan).sort()).toEqual(Object.keys(beklenen).sort());
  for (const [u, n] of Object.entries(beklenen)) expect(Math.abs(uzaktan[u]! - n), u).toBeLessThanOrEqual(u.endsWith('/push') ? 5 : 0);
}, 120_000);
