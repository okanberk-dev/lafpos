import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Dil, etkinDiliKur } from '@shared/dil';
import type { StokAcikBelgeDTO } from '@shared/stok-belgesi';
import { trCeviri } from '../src/lib/dil';
import { okutmaBildirimi, okutmaNedeni } from '../src/lib/belgeOkutma';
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
/** Kimliği daha önce yazılmış okutmanın yanıtı: kaydın bugünkü hali */
const yazilmis = (ek: object) => Response.json({ id: 'x', ad: 'Havlu', barkod: 'B', adet: 2, at: 0, durum: 'bekliyor', geriAlinan: null, geriAlindi: false, ...ek });
/** Sekmenin depoya son yazdığı, öbür sekmeye `storage` olayıyla gider */
const olayGonder = (s: { k: OkutmaKuyrugu }) => {
  for (const [k, v] of depo) s.k.depoOlayi(k, v);
};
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
  etkinDiliKur('tr');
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
    expect(s.k.anlik()).toMatchObject([{ kod: 'B', durum: 'sayilmadi' }, { kod: 'C', durum: 'sayilmadi' }]);
    expect(s.k.anlik().map((o) => okutmaNedeni(o))).toEqual(['Belge açık değil', 'Belge açık değil']);
    expect(s.sonuclar.every((x) => 'sayilmadi' in x)).toBe(true);
    // Yenilenen sayfada da durur
    expect(sayfa().gorunen()).toEqual([['B', 'sayilmadi'], ['C', 'sayilmadi']]);
    const [b, c] = s.k.anlik();
    s.k.kaldir(b!.id);
    s.k.yenidenGonder(c!.id);
    await gec(0);
    expect(istekler.at(-1)!.id).toBe(c!.id);
    expect([s.gorunen(), depo.size, [...sayilan.keys()]]).toEqual([[], 0, [c!.id]]);
  });

  it('reddedilen okutma yeniden gönderilince sonucu yine belirsizdir: yanıtı gelmeden yenilenen sayfa onu "sayılmadı" göstermez', async () => {
    sira = [ret(409, 'belge_kapali'), 'yazip-sus'];
    const ilk = sayfa();
    ilk.k.okut(SAYIM, 'B', 2);
    await gec(0);
    expect(ilk.gorunen()).toEqual([['B', 'sayilmadi']]);
    const id = ilk.k.anlik()[0]!.id;
    ilk.k.yenidenGonder(id);
    // Daha istek yoldayken: ekranda da cihazda da belirsiz, nedeni silinmiş, kaldırılamaz
    expect(ilk.k.anlik()).toMatchObject([{ durum: 'belirsiz' }]);
    expect(okutmaNedeni(ilk.k.anlik()[0]!)).toBeNull();
    ilk.k.kaldir(id);
    expect(JSON.parse([...depo.values()][0]!)).toMatchObject({ id, durum: 'belirsiz' });
    await gec(0);
    const yeni = sayfa();
    expect(yeni.gorunen()).toEqual([['B', 'belirsiz']]);
    await gec(0);
    expect([istekler.length, kimlikler(), [...sayilan.values()].map((g) => g.adet), yeni.gorunen(), depo.size]).toEqual([3, [id], [2], [], 0]);
  });

  it('yeniden gönderilen okutma yine kesin reddedilirse "sayılmadı"ya döner', async () => {
    sira = [ret(409, 'belge_kapali'), ret(409, 'training_mode')];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    await gec(0);
    s.k.yenidenGonder(s.k.anlik()[0]!.id);
    await gec(60_000);
    expect([istekler.length, s.gorunen(), sayilan.size]).toEqual([2, [['B', 'sayilmadi']], 0]);
    expect(JSON.parse([...depo.values()][0]!)).toEqual(s.k.anlik()[0]);
  });

  it('iki sekme: birinin yeniden gönderdiği ya da reddedilen okutmanın durumu öbüründe de değişir', async () => {
    sira = [ret(409, 'belge_kapali')];
    const a = sayfa();
    a.k.okut(SAYIM, 'B', 1);
    await gec(0);
    const b = sayfa();
    const id = b.k.anlik()[0]!.id;
    expect(b.gorunen()).toEqual([['B', 'sayilmadi']]);
    hep = 'yazip-kop';
    a.k.yenidenGonder(id);
    await gec(0);
    olayGonder(b);
    expect(b.k.anlik()).toMatchObject([{ id, durum: 'belirsiz' }]);
    expect(okutmaNedeni(b.k.anlik()[0]!)).toBeNull();
    b.k.kaldir(id);
    expect([b.gorunen(), depo.size]).toEqual([[['B', 'belirsiz']], 1]);
    // İlk sekme kapanır: öbürü aynı kimlikle kendisi dener
    a.kapat();
    hep = ret(409, 'belge_kapali');
    const n = istekler.length;
    await gec(2_000);
    expect([istekler.length, kimlikler(), b.gorunen()]).toEqual([n + 1, [id], [['B', 'sayilmadi']]]);
    olayGonder(a);
    expect(a.gorunen()).toEqual([['B', 'sayilmadi']]);
    expect(okutmaNedeni(a.k.anlik()[0]!)).toBe('Belge açık değil');
  });

  it('sıradaki okutma beklerken öbür sekmede reddedildiyse kendiliğinden yeniden gitmez', async () => {
    hep = 'ag';
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    s.k.okut(SAYIM, 'C', 1);
    await gec(0);
    istekler = [];
    sira = [ret(500, 'server_error')];
    s.k.yenidenGonder();
    // Baştaki yanıt beklenirken
    const [anahtar, deger] = [...depo].find(([, v]) => JSON.parse(v).kod === 'C')!;
    s.k.depoOlayi(anahtar, JSON.stringify({ ...JSON.parse(deger), durum: 'sayilmadi' }));
    hep = null;
    await gec(60_000);
    expect([istekler.map((i) => i.kod), s.gorunen()]).toEqual([['B', 'B'], [['C', 'sayilmadi']]]);
  });

  it('öbür sekmenin olayı yoldaki okutmayı, bozuk ya da başka kimlikli kayıt hiçbir okutmayı değiştirmez; yanıtsız kalan deneme depoya yeniden yazılır', async () => {
    sira = ['sus'];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    await gec(2_100);
    const [anahtar, deger] = [...depo][0]!;
    const redli = JSON.stringify({ ...JSON.parse(deger), durum: 'sayilmadi' });
    depo.set(anahtar, redli);
    s.k.depoOlayi(anahtar, redli);
    expect(s.gorunen()).toEqual([['B', 'belirsiz']]);
    hep = 'ag';
    await gec(okutmaZamanlama.sureMs);
    expect(JSON.parse(depo.get(anahtar)!).durum).toBe('belirsiz');
    for (const v of ['{', 'null', JSON.stringify({ ...JSON.parse(redli), id: 'baska' })]) s.k.depoOlayi(anahtar, v);
    expect(s.gorunen()).toEqual([['B', 'belirsiz']]);
  });

  it('panelin yazmadığı okutma (200, "yazilmadi") sayılmış gibi kaybolmaz: "sayılmadı" kalır, yeniden gönderilmez, yalnız kaldırılır', async () => {
    sira = ['yazip-kop', yazilmis({ durum: 'yazilmadi' })];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 2);
    await gec(2_000);
    expect(s.k.anlik()).toMatchObject([{ kod: 'B', durum: 'sayilmadi', panelYazmadi: true }]);
    expect(okutmaNedeni(s.k.anlik()[0]!)).toMatch(/paneli bu okutmayı belgeye yazmadı/);
    expect(okutmaBildirimi(trCeviri, s.sonuclar[0]!)).toEqual({ tur: 'err', metin: okutmaNedeni(s.k.anlik()[0]!) });
    // Yenilenen sayfada da durur; aynı kimlik yeniden gitse de sonuç değişmez
    const yeni = sayfa();
    const id = yeni.k.anlik()[0]!.id;
    yeni.k.yenidenGonder(id);
    yeni.k.yenidenGonder();
    await gec(60_000);
    expect([istekler.length, yeni.gorunen()]).toEqual([2, [['B', 'sayilmadi']]]);
    yeni.k.kaldir(id);
    expect([yeni.gorunen(), depo.size]).toEqual([[], 0]);
  });

  it('geç gelen yanıtın bildirimi: sayılan "sayıldı", geri alınmış okutma sessiz, panelin eksik yazdığı "denetleyin"; hızlı yanıt sessiz', async () => {
    const bildirimler: unknown[] = [];
    for (const ek of [{}, { geriAlindi: true }, { durum: 'denetle' }]) {
      sira = ['yazip-kop', yazilmis(ek)];
      const s = sayfa();
      s.k.okut(SAYIM, 'B', 2);
      await gec(2_000);
      expect([s.gorunen(), depo.size]).toEqual([[], 0]);
      bildirimler.push(okutmaBildirimi(trCeviri, s.sonuclar[0]!));
      s.kapat();
    }
    expect(bildirimler).toEqual([{ tur: 'ok', metin: 'Okutma sayıldı: Havlu, 2 adet' }, null, { tur: 'warn', metin: expect.stringMatching(/Havlu.*#8/) }]);
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 2);
    await gec(0);
    expect(okutmaBildirimi(trCeviri, s.sonuclar[0]!)).toBeNull();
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

/**
 * Aynı cihazda birkaç sekme: birinin depoya yazdığı öbürlerine tarayıcının `storage` olayıyla gider (yazana gitmez, değer
 * aynıysa hiç gitmez). `ol`: sekme kapandı, artık ne yazar ne duyar
 */
describe('stok ekranı açık öbür sekme', () => {
  type Sekme = { k: OkutmaKuyrugu; sonuclar: OkutmaSonucu[]; ekran: () => void; cizim: () => number; gorunen: () => string[][]; ol: () => void };
  let sekmeler: Set<Sekme>;
  beforeEach(() => void (sekmeler = new Set()));

  function sekme(ac = true): Sekme {
    let cizim = 0;
    const duyur = (anahtar: string, yeni: string | null) =>
      queueMicrotask(() => {
        for (const s of sekmeler) if (s !== ben) s.k.depoOlayi(anahtar, yeni);
      });
    const yerel = {
      ...depoOf(depo),
      get length() {
        return depo.size;
      },
      setItem: (k: string, v: string) => {
        if (depo.get(k) === v) return;
        depo.set(k, v);
        duyur(k, v);
      },
      removeItem: (k: string) => void (depo.delete(k) && duyur(k, null)),
    };
    const k = new OkutmaKuyrugu(() => (sekmeler.has(ben) ? yerel : null));
    const sonuclar: OkutmaSonucu[] = [];
    k.sonucDinle((s) => sonuclar.push(s));
    let kapat = () => undefined as void;
    const ekran = () => void (kapat = k.abone(() => void cizim++));
    const ben: Sekme = { k, sonuclar, ekran, cizim: () => cizim, gorunen: () => k.anlik().map((o) => [o.kod, o.durum]), ol: () => (kapat(), void sekmeler.delete(ben)) };
    sekmeler.add(ben);
    if (ac) ekran();
    return ben;
  }

  it('yanıtı gelmeyen okutma açık duran öbür sekmede de "belirsiz" görünür; okutan sekme kapanınca aynı kimlikle oradan gider, bir kez sayılır', async () => {
    const b = sekme();
    const a = sekme();
    hep = 'ag';
    a.k.okut(SAYIM, 'B', 2);
    await gec(0);
    a.k.okut(SAYIM, 'C', 1);
    await gec(0);
    expect([a.gorunen(), b.gorunen()]).toEqual([[['B', 'belirsiz'], ['C', 'belirsiz']], [['B', 'belirsiz'], ['C', 'belirsiz']]]);
    expect(b.k.anlik().map((o) => o.id)).toEqual(a.k.anlik().map((o) => o.id));
    a.ol();
    hep = null;
    await gec(10_000);
    expect([kimlikler().length, [...sayilan.values()].map((g) => [g.kod, g.adet]), b.gorunen(), depo.size]).toEqual([2, [['B', 2], ['C', 1]], [], 0]);
    expect(b.sonuclar.map((s) => s.gecikti)).toEqual([true, true]);
  });

  it('okutan sekme yanıt beklerken kapanırsa okutma öbür sekmede 2 sn sonra görünür ve aynı kimlikle gider', async () => {
    const b = sekme();
    const a = sekme();
    sira = ['yazip-sus'];
    a.k.okut(SAYIM, 'B', 1);
    await gec(500);
    a.ol();
    expect(b.gorunen()).toEqual([]);
    await gec(okutmaZamanlama.yavasMs);
    expect(b.gorunen()).toEqual([['B', 'belirsiz']]);
    await gec(2_000);
    expect([istekler.length, kimlikler().length, sayilan.size, b.gorunen(), depo.size]).toEqual([2, 1, 1, [], 0]);
  });

  it('hemen sayılan okutma öbür sekmede hiç görünmez, oradan ikinci istek çıkmaz', async () => {
    const b = sekme();
    const a = sekme();
    for (const kod of ['B', 'C']) a.k.okut(SAYIM, kod, 1);
    await gec(60_000);
    expect([istekler.length, sayilan.size, b.cizim(), b.sonuclar, depo.size]).toEqual([2, 2, 0, [], 0]);
  });

  it('reddedilen okutma öbür sekmede de nedeniyle görünür, kendiliğinden gitmez; birinde kaldırılınca öbüründen de kalkar', async () => {
    const b = sekme();
    const a = sekme();
    sira = [ret(409, 'belge_kapali')];
    a.k.okut(SAYIM, 'B', 1);
    await gec(60_000);
    expect([istekler.length, b.gorunen(), okutmaNedeni(b.k.anlik()[0]!)]).toEqual([1, [['B', 'sayilmadi']], 'Belge açık değil']);
    b.k.kaldir(b.k.anlik()[0]!.id);
    await gec(0);
    expect([a.gorunen(), b.gorunen(), depo.size]).toEqual([[], [], 0]);
  });

  it('stok ekranı kapalı sekme öbürünün okutmasını almaz, göndermez; ekran açılınca depodan okur. Süresi geçmiş ve bozuk kayıt alınmaz', async () => {
    const b = sekme(false);
    const a = sekme();
    hep = 'ag';
    a.k.okut(SAYIM, 'B', 1);
    await gec(0);
    a.ol();
    await gec(60_000);
    expect([istekler.length, b.gorunen()]).toEqual([1, []]);
    b.ekran();
    expect(b.gorunen()).toEqual([['B', 'belirsiz']]);
    const [anahtar, deger] = [...depo][0]!;
    const baska = (ek: object) => JSON.stringify({ ...JSON.parse(deger), id: 'y', ...ek });
    const yeni = anahtar.replace(/okutma\..*/, 'okutma.y');
    for (const v of ['{', 'null', null, baska({ id: 'z' }), baska({ an: Date.now() - 61 * 86400_000 })]) b.k.depoOlayi(yeni, v);
    expect(b.gorunen()).toEqual([['B', 'belirsiz']]);
  });
});

/** Ortak kasada satır sonraki kişiye de görünür: neden saklanan cümle değil, ekranın o anki dilinde kurulur (docs/10-DIL.md §2) */
describe('sayılmayan okutmanın nedeni', () => {
  const KAPALI = 'Belge #8 panelde açık değil; "Panelden belgeleri al" ile listeyi yenileyin';
  /** Sunucu Türkçeyi hep gönderir, anahtarı yalnız Türkçe görmeyen kişiye ekler */
  const kapali = (dil: Dil) => Response.json({ error: KAPALI, code: 'belge_kapali', ...(dil === 'tr' ? {} : { anahtar: 'hata.belge_kapali', degerler: { belge: 8 } }) }, { status: 409 });

  it.each([['tr', 'en'], ['en', 'tr']] as const)('%s ekranda reddedilen okutmanın nedeni %s ekranda o dilde okunur', async (once, sonra) => {
    const beklenen: Record<Dil, RegExp[]> = {
      tr: [/^Belge #8 panelde açık değil; /, /^Asil yönetim paneli bu okutmayı belgeye yazmadı/],
      en: [/^Document #8 isn’t open in the panel; /, /^The Asil admin panel didn’t record this scan/],
    };
    const denetle = (k: OkutmaKuyrugu, dil: Dil) => k.anlik().forEach((o, i) => expect(okutmaNedeni(o)).toMatch(beklenen[dil][i]!));
    etkinDiliKur(once);
    sira = [kapali(once), yazilmis({ durum: 'yazilmadi' })];
    const s = sayfa();
    s.k.okut(SAYIM, 'B', 1);
    s.k.okut(SAYIM, 'C', 1);
    await gec(0);
    denetle(s.k, once);
    s.kapat();
    // Kişi değişti: aynı sayfanın kuyruğu ve yenilenen sayfa
    etkinDiliKur(sonra);
    const yeni = sayfa();
    expect([s.k.anlik().length, yeni.k.anlik().length]).toEqual([2, 2]);
    denetle(s.k, sonra);
    denetle(yeni.k, sonra);
  });

  it('okutmanın öbür kesin retleri de Türkçe kaydedilse İngilizce ekranda çevrilir', async () => {
    const retler = [['training_mode', 409, 'hata.okutma_deneme'], ['adetle_sayilmiyor', 409, 'hata.okutma_kesirli'], ['kod_bos', 400, 'hata.okutma_kod_bos'], ['okutma_kimligi', 409, 'hata.okutma_kimligi']] as const;
    sira = [...retler.map(([code, status, anahtar]) => Response.json({ error: trCeviri(anahtar), code }, { status })), Response.json({ error: 'Bu kasa Asil yönetim paneline bağlı değil ya da stok kapalı', code: 'panel_bagli_degil' }, { status: 409 })];
    const s = sayfa();
    for (const kod of ['A', 'B', 'C', 'D', 'E']) s.k.okut(SAYIM, kod, 1);
    await gec(0);
    etkinDiliKur('en');
    const nedenler = s.k.anlik().map((o) => okutmaNedeni(o)!);
    expect(nedenler).toHaveLength(5);
    for (const n of nedenler) expect(n).not.toMatch(/[ığşİĞŞ]|okutma/);
  });
});
