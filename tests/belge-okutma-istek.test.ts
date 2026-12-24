import { MutationObserver, onlineManager, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADET_AYARI, adetYazimi, geriAlIstegi, okutmaSorgusu } from '../src/lib/belgeOkutma';
import { OkuyucuAlgilayici } from '../src/lib/okuyucu/algilayici';

/**
 * Okutma penceresinin istekleri (src/lib/belgeOkutma.ts): kasa bilgisayarının ağı düşünce tarayıcı "çevrimdışı" der, ama
 * istek kasanın kendi sunucusuna gider. İstek tarayıcının çevrimiçi durumunu beklemez ve belgesini kendi taşır: pencere
 * yanıt gelmeden başka belgeye geçse de geri alma ilk belgeye yazılır. Okutmanın kendisi: tests/okutma-kuyrugu.test.ts
 */
const gercekFetch = globalThis.fetch;
let istekler: string[] = [];
let qc: QueryClient;
/** Her yanıt bu söz bitince gelir (yanıtı geciken istek) */
let kapi: Promise<void> = Promise.resolve();

const sonraki = () => new Promise((r) => setTimeout(r, 20));
const hata = () => undefined;

beforeEach(() => {
  istekler = [];
  kapi = Promise.resolve();
  qc = new QueryClient();
  qc.mount();
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    istekler.push([init?.method, url, init?.body].filter(Boolean).join(' '));
    await kapi;
    return Response.json({ ok: true });
  }) as typeof fetch;
});
afterEach(() => {
  onlineManager.setOnline(true);
  qc.unmount();
  qc.clear();
  globalThis.fetch = gercekFetch;
});

describe('okutma penceresinin istekleri', () => {
  it('tarayıcı çevrimdışıyken geri alma hemen kasanın sunucusuna gider; ağ dönünce yinelenmez', async () => {
    onlineManager.setOnline(false);
    const geriAl = new MutationObserver(qc, geriAlIstegi(qc, hata));
    void geriAl.mutate({ belge: 8, olay: 'x' });
    await sonraki();
    const giden = ['POST /api/stock/belge/8/geri-al {"olay":"x"}'];
    expect(istekler).toEqual(giden);
    expect([geriAl.getCurrentResult().isPaused, geriAl.getCurrentResult().status]).toEqual([false, 'success']);
    onlineManager.setOnline(true);
    await sonraki();
    expect(istekler).toEqual(giden);
  });

  it('tarayıcı çevrimdışıyken açılan pencerenin listesi de gelir', async () => {
    onlineManager.setOnline(false);
    const q = new QueryObserver(qc, okutmaSorgusu(8));
    const birak = q.subscribe(() => undefined);
    await sonraki();
    expect(istekler).toEqual(['GET /api/stock/belge/8']);
    expect(q.getCurrentResult().status).toBe('success');
    birak();
  });

  it('yanıt gelmeden pencere başka belgeye geçerse geri alma ve listenin yenilenmesi ilk belgede kalır', async () => {
    let ac = () => {};
    kapi = new Promise((r) => (ac = r));
    qc.setQueryData(okutmaSorgusu(8).queryKey, { belge: 8 } as never);
    qc.setQueryData(okutmaSorgusu(9).queryKey, { belge: 9 } as never);
    const geriAl = new MutationObserver(qc, geriAlIstegi(qc, hata));
    void geriAl.mutate({ belge: 8, olay: 'y' });
    // Pencere kapandı, çıkış #9 açıldı: yeni çizim bekleyen isteğin seçeneklerini de değiştirir
    geriAl.setOptions(geriAlIstegi(qc, hata));
    ac();
    await sonraki();
    expect(istekler).toEqual(['POST /api/stock/belge/8/geri-al {"olay":"y"}']);
    expect(qc.getQueryState(okutmaSorgusu(8).queryKey)!.isInvalidated).toBe(true);
    expect(qc.getQueryState(okutmaSorgusu(9).queryKey)!.isInvalidated).toBe(false);
  });
});

describe('yanıtı kaybolan geri alma', () => {
  it('hatada da liste yeniden okunur: geri alma yazılmış olabilir', async () => {
    globalThis.fetch = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    qc.setQueryData(okutmaSorgusu(8).queryKey, { belge: 8 } as never);
    const geriAl = new MutationObserver(qc, geriAlIstegi(qc, hata));
    await geriAl.mutate({ belge: 8, olay: 'z' }).catch(() => undefined);
    expect(qc.getQueryState(okutmaSorgusu(8).queryKey)!.isInvalidated).toBe(true);
  });
});

/**
 * Adet kutusu (ADET_AYARI, adetYazimi): sayarken önce adet yazılır, sonra okutulur. Odak kutudayken barkodun rakamları
 * adede eklenmez (12 yerine 1260). Kutunun kendisi tarayıcıda denenir (e2e/perakende.mjs `malKabulAkisi`)
 */
describe('adet kutusunda okutma', () => {
  /** Tuşlar `ara` ms arayla; kutuya düşenler ve okutma */
  const yaz = (metin: string, ara: number, sonek = 'Enter') => {
    const alg = new OkuyucuAlgilayici<string>(ADET_AYARI);
    let kutu = '';
    let okutma: string | null = null;
    let t = 1000;
    for (const key of [...metin, sonek]) {
      t += ara;
      const k = alg.tus({ key, zaman: t }, key);
      kutu += (k.birak ?? []).join('');
      okutma ??= k.okutma?.kod ?? null;
    }
    return { kutu, okutma };
  };

  it('okuyucunun kodu kutuya düşmez, okutma olur (Bluetooth okuyucunun 45 ms aralığında da); elle yazılan adet kutuda kalır', () => {
    expect(yaz('6001234500012', 5)).toEqual({ kutu: '', okutma: '6001234500012' });
    expect(yaz('PIL-WHT-5070', 45)).toEqual({ kutu: '', okutma: 'PIL-WHT-5070' });
    // Dört hane ne kadar hızlı yazılsa da adettir
    expect(yaz('1200', 10)).toEqual({ kutu: '1200', okutma: null });
    expect(yaz('12', 120)).toEqual({ kutu: '12', okutma: null });
  });

  it('kutuda en çok 4 rakam kalır; fazlası (yavaş okuyucu) bildirilir', () => {
    expect(adetYazimi('12')).toEqual({ adet: '12', tasti: false });
    expect(adetYazimi('9999')).toEqual({ adet: '9999', tasti: false });
    expect(adetYazimi('1x2')).toEqual({ adet: '12', tasti: false });
    expect(adetYazimi('12600')).toEqual({ adet: '1260', tasti: true });
  });
});
