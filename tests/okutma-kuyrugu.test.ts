import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StokAcikBelgeDTO } from '@shared/stok-belgesi';
import { OkutmaKuyrugu, okutmaZamanlama, type OkutmaSonucu } from '../src/lib/okutma-kuyrugu';

/**
 * Okutmanın sayfadan kasaya gönderimi (src/lib/okutma-kuyrugu.ts). Sahte kasa kimlik başına bir kez yazar (sunucunun kuralı,
 * tests/stok-belgesi-olay.test.ts). Sınanan: yanıtı kaybolan okutma (ağ, zaman aşımı, yenilenen sayfa, çift basış, iki
 * sekme) aynı kimlikle gider ve bir kez sayılır; iki okutma iki kimliktir; sayılmayan okutma nedeniyle ekranda kalır
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SAYIM: StokAcikBelgeDTO = { belge: 8, tur: 'sayim', kapsam: 'tam', acildi: 0 };
const CIKIS: StokAcikBelgeDTO = { belge: 9, tur: 'cikis', acildi: 0 };
type Govde = { id: string; kod: string; adet: number; gecikme: number };
type Davranis = 'ag' | 'yazip-kop' | 'sus' | 'yazip-sus' | Response | null;

const gercekFetch = globalThis.fetch;
let istekler: ({ yol: string } & Govde)[] = [];
/** Kasanın yazdıkları: kimlik → adet */
let sayilan: Map<string, Govde>;
/** Sıradaki isteğe davranış; boşsa yazar ve yanıtlar */
let sira: Davranis[] = [];
let hep: Davranis = null;
let depo: Map<string, string>;

const depoOf = (m: Map<string, string>) => ({
  get length() {
    return m.size;
  },
  key: (i: number) => [...m.keys()][i] ?? null,
  getItem: (k: string) => m.get(k) ?? null,
  setItem: (k: string, v: string) => void m.set(k, v),
  removeItem: (k: string) => void m.delete(k),
});
/** Sayfa: kendi kuyruğu ve sonuçları, ortak depo; `ac` stok ekranını açar */
function sayfa(ac = true) {
  const k = new OkutmaKuyrugu(() => depoOf(depo));
  const sonuclar: OkutmaSonucu[] = [];
  k.sonucDinle((s) => sonuclar.push(s));
  const kapat = ac ? k.abone(() => undefined) : () => undefined;
  return { k, sonuclar, kapat, gorunen: () => k.anlik().map((o) => [o.kod, o.durum]) };
}
const ret = (status: number, code: string) => Response.json({ error: 'Belge açık değil', code }, { status });

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  istekler = [];
  sayilan = new Map();
  sira = [];
  hep = null;
  depo = new Map();
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const g = JSON.parse(String(init.body)) as Govde;
    istekler.push({ yol: url, ...g });
    const d = sira.length ? sira.shift()! : hep;
    if (d instanceof Response) return d.clone();
    if (d !== 'ag' && d !== 'sus') sayilan.has(g.id) || sayilan.set(g.id, g);
    if (d === 'ag' || d === 'yazip-kop') throw new TypeError('fetch failed');
    if (d === 'sus' || d === 'yazip-sus') return new Promise((_, red) => init.signal!.addEventListener('abort', () => red(new DOMException('', 'AbortError'))));
    return Response.json({ id: g.id, ad: 'Havlu', barkod: g.kod, adet: g.adet, at: 0, durum: 'bekliyor', geriAlinan: null, geriAlindi: false });
  }) as unknown as typeof fetch;
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = gercekFetch;
});
const gec = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const kimlikler = () => [...new Set(istekler.map((i) => i.id))];

describe('okutma kuyruğu', () => {
  it('her okutma kendi uuid’siyle gider: aynı ürün iki kez okutulursa ikisi de sayılır, ekranda bekleyen kalmaz', async () => {
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 2);
    s.k.okut(SAYIM, 'B', 2);
    await gec(0);
    expect(istekler.map(({ yol, kod, adet, gecikme }) => [yol, kod, adet, gecikme])).toEqual([['/api/stock/belge/8/okut', 'B', 2, 0], ['/api/stock/belge/8/okut', 'B', 2, 0]]);
    expect(kimlikler()).toHaveLength(2);
    for (const id of kimlikler()) expect(id).toMatch(UUID);
    expect([s.gorunen(), depo.size, sayilan.size]).toEqual([[], 0, 2]);
    expect(s.sonuclar.map((x) => x.gecikti)).toEqual([false, false]);
    await gec(120_000);
    expect(istekler).toHaveLength(2);
  });

  it.each(['ag', 'yazip-kop'] as const)('yanıt gelmedi (%s): okutma "belirsiz" kalır, aynı kimlikle kendiliğinden gider, bir kez sayılır ve söylenir', async (d) => {
    sira = [d];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 3);
    await gec(0);
    expect([s.gorunen(), depo.size]).toEqual([[['B', 'belirsiz']], 1]);
    await gec(2_000);
    expect(istekler.map((i) => i.id)).toEqual([istekler[0]!.id, istekler[0]!.id]);
    // Okutmanın anı korunur: sunucuya geçen süre gider
    expect(istekler.map((i) => i.gecikme)).toEqual([0, 2_000]);
    expect([s.gorunen(), depo.size, [...sayilan.values()].map((g) => g.adet)]).toEqual([[], 0, [3]]);
    expect(s.sonuclar).toHaveLength(1);
    expect(s.sonuclar[0]).toMatchObject({ gecikti: true, sayildi: { adet: 3 } });
  });

  it('yanıt geciken okutma 2 sn sonra görünür, zaman aşımından sonra aynı kimlikle gider', async () => {
    sira = ['yazip-sus'];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    await gec(1_900);
    expect(s.gorunen()).toEqual([['B', 'gidiyor']]);
    await gec(200);
    expect(s.gorunen()).toEqual([['B', 'belirsiz']]);
    // Yoldayken "Yeniden gönder" ikinci istek açmaz
    s.k.yenidenGonder();
    s.k.yenidenGonder();
    await gec(0);
    expect(istekler).toHaveLength(1);
    await gec(okutmaZamanlama.sureMs + 2_000);
    expect([istekler.length, kimlikler().length, sayilan.size, s.gorunen()]).toEqual([2, 1, 1, []]);
  });

  it('"Yeniden gönder"e çift basış: aynı kimlik, bir kez sayılır', async () => {
    sira = ['yazip-kop'];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    await gec(0);
    s.k.yenidenGonder();
    s.k.yenidenGonder();
    await gec(0);
    expect([istekler.length, kimlikler().length, sayilan.size, s.gorunen()]).toEqual([2, 1, 1, []]);
  });

  it('sayfa yanıt gelmeden yenilenir: okutma cihazda durur, ekran açılınca aynı kimlikle gider', async () => {
    sira = ['yazip-sus'];
    const ilk = sayfa();
    ilk.k.okut(CIKIS, 'B', 4);
    await gec(0);
    const yeni = sayfa(false);
    expect(yeni.gorunen()).toEqual([]);
    yeni.k.abone(() => undefined);
    expect(yeni.k.anlik()).toMatchObject([{ kod: 'B', adet: 4, durum: 'belirsiz', belge: CIKIS }]);
    await gec(0);
    expect(istekler.map((i) => i.yol)).toEqual(['/api/stock/belge/9/okut', '/api/stock/belge/9/okut']);
    expect([kimlikler().length, sayilan.size, yeni.gorunen(), depo.size]).toEqual([1, 1, [], 0]);
    expect(yeni.sonuclar).toMatchObject([{ gecikti: true }]);
  });

  it('iki sekme aynı okutmayı gönderirse bir kez sayılır; birinde sayılan öbüründe de kalkar', async () => {
    hep = 'ag';
    const a = sayfa();
    a.k.okut(SAYIM, 'B', 1);
    a.k.okut(SAYIM, 'C', 1);
    await gec(0);
    const b = sayfa();
    await gec(0);
    expect([a.gorunen(), b.gorunen()]).toEqual([[['B', 'belirsiz'], ['C', 'belirsiz']], [['B', 'belirsiz'], ['C', 'belirsiz']]]);
    hep = null;
    a.k.yenidenGonder();
    b.k.yenidenGonder();
    await gec(0);
    expect([a.gorunen(), b.gorunen(), kimlikler().length, sayilan.size]).toEqual([[], [], 2, 2]);
    // Öbür sekmenin deposundan silinen kayıt (`storage` olayı)
    hep = 'ag';
    a.k.okut(SAYIM, 'D', 1);
    await gec(0);
    const c = sayfa();
    await gec(0);
    const anahtar = [...depo.keys()][0]!;
    c.k.depoOlayi(anahtar, 'x');
    c.k.depoOlayi('baska.kayit', null);
    c.k.depoOlayi(null, null);
    expect(c.gorunen()).toEqual([['D', 'belirsiz']]);
    c.k.depoOlayi(anahtar, null);
    expect(c.gorunen()).toEqual([]);
  });

  it('kasanın reddettiği okutma nedeniyle "sayılmadı" kalır, kendiliğinden gitmez; elle aynı kimlikle gider ya da kaldırılır', async () => {
    sira = [ret(409, 'belge_kapali'), ret(409, 'belge_kapali')];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    s.k.okut(SAYIM, 'C', 1);
    await gec(60_000);
    expect(istekler).toHaveLength(2);
    expect(s.k.anlik()).toMatchObject([{ kod: 'B', durum: 'sayilmadi', neden: 'Belge açık değil' }, { kod: 'C', durum: 'sayilmadi' }]);
    expect(s.sonuclar.every((x) => 'hata' in x)).toBe(true);
    // Yenilenen sayfada da durur
    expect(sayfa().gorunen()).toEqual([['B', 'sayilmadi'], ['C', 'sayilmadi']]);
    const [b, c] = s.k.anlik();
    s.k.kaldir(b!.id);
    s.k.yenidenGonder(c!.id);
    await gec(0);
    expect(istekler.at(-1)!.id).toBe(c!.id);
    expect([s.gorunen(), depo.size, [...sayilan.keys()]]).toEqual([[], 0, [c!.id]]);
  });

  it('kesin olmayan yanıt (5xx, 401, 403, 429, kodsuz 409) "sayılmadı" denmez ve kaldırılamaz', async () => {
    for (const r of [ret(500, 'server_error'), ret(503, 'bakim'), ret(401, 'unauthorized'), ret(403, 'forbidden'), ret(429, 'rate_limited'), new Response('', { status: 409 })]) {
      hep = r;
      depo = new Map();
      const s = sayfa();
      s.k.okut(SAYIM, 'B', 1);
      await gec(0);
      s.k.kaldir(s.k.anlik()[0]!.id);
      expect(s.gorunen()).toEqual([['B', 'belirsiz']]);
      s.kapat();
    }
  });

  it('kasaya ulaşılamazken bekleyenler artan aralıkla, sıranın başıyla yoklanır; dönünce hepsi sırayla gider', async () => {
    hep = 'ag';
    const s = sayfa();
    for (const kod of ['A', 'B', 'C']) s.k.okut(SAYIM, kod, 1);
    await gec(0);
    istekler = [];
    await gec(2_000 + 5_000 + 10_000 + 30_000 + 30_000);
    expect(istekler.map((i) => i.kod)).toEqual(['A', 'A', 'A', 'A', 'A']);
    hep = null;
    istekler = [];
    await gec(30_000);
    expect([istekler.map((i) => i.kod), sayilan.size, s.gorunen()]).toEqual([['A', 'B', 'C'], 3, []]);
  });

  it('stok ekranı kapanınca aralıklı deneme durur, açılınca hemen sürer', async () => {
    hep = 'ag';
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    await gec(0);
    s.kapat();
    await gec(300_000);
    expect(istekler).toHaveLength(1);
    hep = null;
    s.k.abone(() => undefined);
    await gec(0);
    expect([istekler.length, sayilan.size]).toEqual([2, 1]);
  });

  it('depo kapalı ya da kaydı bozuk: okutma yine gider, bozuk ve çok eski kayıt atılır', async () => {
    const k = new OkutmaKuyrugu(() => {
      throw new Error('kapalı');
    });
    k.abone(() => undefined);
    k.okut(SAYIM, 'B', 1);
    await gec(0);
    expect([k.anlik().length, sayilan.size]).toEqual([0, 1]);
    depo.set('asilpos.okutma.bozuk', '{');
    depo.set('asilpos.okutma.eski', JSON.stringify({ id: 'eski', kod: 'B', adet: 1, an: Date.now() - 61 * 86400_000, belge: SAYIM, durum: 'belirsiz' }));
    depo.set('asilpos.token', 't');
    expect(sayfa().gorunen()).toEqual([]);
    expect([...depo.keys()]).toEqual(['asilpos.token']);
  });
});
