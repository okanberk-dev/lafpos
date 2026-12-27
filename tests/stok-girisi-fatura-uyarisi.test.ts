import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STOK_METIN, stokAnahtari, type StokGirisSatiri, type StokMalzemeListesi } from '@shared/stok-girisi';
import { addDays, businessDate } from '@shared/time';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';
import { type Harness, startApp } from './harness';

/**
 * Kasadan mal girişinde fatura kalemi uyarısı (docs/03-ENTEGRASYON.md §4.14; server/sync/stok-girisi.ts). Panel `v=2` ile
 * istenen malzeme listesine, kabul ettiği iki gün için hangi malzemenin fatura kaleminin deftere girdiğini ekler; kasa
 * ekrana yalnız girişin yazılacağı günü verir. Uyarıdır, girişi hiçbir durumda durdurmaz: alan yok, bozuk, panel eski, yavaş ya da
 * kapalıyken liste ve giriş bugünkü gibidir. Yalnız `stok.yonet`; miktar, tutar, tedarikçi ve fatura numarası gelmez.
 */

const SECRET = 's'.repeat(48);
const LISTE = '/api/panel/pos/stok/malzemeler';
const GIRIS = '/api/panel/pos/stok/giris';
const YOL = '/sync/lafmaliyet/stok/malzemeler';
/** Açık duran ekranın günü yenilediği uç: yalnız kasada saklanan listeden */
const UYARI = '/sync/lafmaliyet/stok/fatura-uyarisi';

interface Istek {
  method: string;
  url: URL;
  raw: string;
  headers: IncomingMessage['headers'];
}
interface Gun {
  gun: string;
  malzemeler: number[];
}

let h: Harness;
let server: Server;
const istekler: Istek[] = [];
let mod: typeof import('../server/sync/stok-girisi');
let settings: typeof import('../server/lib/settings');
/** Panelin listesine eklenen alan; `undefined` = eski panel, alan yok */
let faturaKalemleri: unknown;
let panel: 'acik' | 'hata' | 'kopuk' | 'eski' = 'acik';

const ORNEK = [
  { id: 12, name: 'Örnek Süt', category: 'Süt ürünleri', units: [{ unit: 'LT', factor: 1000 }, { unit: 'ml', factor: 1 }] },
  { id: 57, name: 'Örnek Çekirdek', category: 'Kahve', units: [{ unit: 'KG', factor: 1000 }, { unit: 'gr', factor: 1 }] },
];

const istekSayisi = (yol = LISTE) => istekler.filter((c) => c.url.pathname === yol).length;
const al = (kim = 'mudur', ek = '') => h.ok<StokMalzemeListesi>(kim, 'GET', `${YOL}${ek}`);
/** Saklanan listeyi siler, panelden yeniden alır */
const tazele = async (alan: unknown) => {
  faturaKalemleri = alan;
  mod.stokListesiniUnut();
  return al();
};
const eskit = () => {
  settings.setSyncState('stok.malzemeler', { ...settings.getSyncState<StokMalzemeListesi>('stok.malzemeler')!, at: 0 });
  mod.stokListesiniUnut({ yalnizSayac: true });
};
const bugun = () => mod.girisGunu();
const dun = () => addDays(bugun(), -1);
const saklanan = () => settings.getSyncState<Record<string, unknown>>('stok.malzemeler');

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      istekler.push({ method: req.method ?? '', url, raw, headers: req.headers });
      const json = (status: number, body: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
      if (url.pathname === LISTE) {
        if (panel === 'kopuk') return void res.destroy();
        if (panel === 'hata') return void json(500, { error: 'server_error' });
        if (panel === 'eski') return void json(404, { error: 'not_found' });
        return void json(200, { version: 1, now: new Date().toISOString(), faturali: true, items: ORNEK, ...(faturaKalemleri === undefined ? {} : { faturaKalemleri }) });
      }
      if (url.pathname === GIRIS) return void json(200, { ok: true, kayit: 1, tekrar: false });
      json(404, { error: 'not_found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  h = await startApp({ LAFMALIYET_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LAFMALIYET_SYNC_SECRET: SECRET });
  settings = await import('../server/lib/settings');
  settings.updateSettings({ demoMode: false, liveSince: Date.now() - 86400_000, okcProvider: 'kapali' });
  mod = await import('../server/sync/stok-girisi');
});
afterAll(async () => {
  h.cleanup();
  await new Promise((r) => server.close(r));
});
beforeEach(() => {
  panel = 'acik';
  faturaKalemleri = undefined;
  mod.stokListesiniUnut();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('istek ve yanıt', () => {
  it('şube ve v=2 sorguda, imza tutuyor; ekran açılışı başına en çok bir istek, bugünkü gibi', async () => {
    const n = istekler.length;
    await tazele([]);
    const yeni = istekler.slice(n);
    expect(yeni).toHaveLength(1);
    const c = yeni[0]!;
    expect(c.url.search).toBe('?sube=marina&v=2');
    const ts = Number(c.headers[TIMESTAMP_HEADER]);
    expect(c.headers[SIGNATURE_HEADER]).toBe(`v1=${sign(SECRET, { timestamp: ts, method: 'GET', url: c.url, body: '' })}`);
    await al();
    await al('mudur', '?yenile=1');
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/girisler');
    expect(istekler.length).toBe(n + 1);
  });

  it('girişin gününün malzemeleri gelir; öteki gün ve panelin ham alanı ekrana gitmez', async () => {
    const l = await tazele([{ gun: bugun(), malzemeler: [57] }, { gun: dun(), malzemeler: [12] }]);
    expect(l.faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57] });
    expect(l.faturali).toBe(true);
    expect(Object.keys(l).sort()).toEqual(['at', 'faturaUyarisi', 'faturali', 'items', 'sube']);
    expect(l.items).toEqual(ORNEK);
    // Saklanan kopyadan da aynı
    const n = istekSayisi();
    expect((await al()).faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57] });
    expect(istekSayisi()).toBe(n);
  });

  it('o gün fatura kalemi yok: boş liste; alan hiç yok (eski panel): uyarı bilinmiyor, liste bugünkü gibi', async () => {
    expect((await tazele([{ gun: bugun(), malzemeler: [] }, { gun: dun(), malzemeler: [12] }])).faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [] });
    expect((await tazele([])).faturaUyarisi).toBeUndefined();
    const eski = await tazele(undefined);
    expect(Object.keys(eski).sort()).toEqual(['at', 'faturali', 'items', 'sube']);
    // Alanı göndermeyen yanıt saklanandan da siler
    await tazele([{ gun: bugun(), malzemeler: [57] }]);
    faturaKalemleri = undefined;
    eskit();
    expect(await al()).not.toHaveProperty('faturaUyarisi');
    expect(saklanan()).not.toHaveProperty('faturaKalemleri');
  });

  it('miktar, tutar, tedarikçi ve fatura numarası gelse de saklanmaz, ekrana gitmez', async () => {
    const l = await tazele([{ gun: bugun(), malzemeler: [57], tedarikci: 'Örnek Toptancı', faturaNo: 'ORN-1', tutar: 12345, miktar: 9 }]);
    expect(l.faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57] });
    for (const metin of [JSON.stringify(l), JSON.stringify(saklanan())]) expect(metin).not.toMatch(/Toptancı|ORN-1|12345|tutar|miktar/);
  });
});

describe('alan bozuksa liste düşmez', () => {
  it.each([
    ['metin', 'evet'],
    ['null', null],
    ['nesne', { gun: '2026-12-27', malzemeler: [57] }],
    ['sayı', 7],
  ])('%s: alan yok sayılır', async (_ad, alan) => {
    const l = await tazele(alan);
    expect(l.items).toHaveLength(2);
    expect(l).not.toHaveProperty('faturaUyarisi');
    expect(l).not.toHaveProperty('hata');
  });

  it('bozuk gün ve bozuk kimlik düşer, geçerliler kalır; yinelenen kimlik bir kez', async () => {
    const l = await tazele([
      null,
      'gün',
      { gun: '2026-02-30', malzemeler: [12] },
      { gun: 20261227, malzemeler: [12] },
      { gun: dun() },
      { gun: bugun(), malzemeler: [57, '12', -3, 0, 1.5, null, {}, 2_147_483_648, 57, 12, 2_147_483_647] },
    ]);
    expect(l.items).toHaveLength(2);
    expect(l.faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57, 12, 2_147_483_647] });
    expect(saklanan()!.faturaKalemleri).toEqual([{ gun: bugun(), malzemeler: [57, 12, 2_147_483_647] }]);
  });

  it('en çok 7 gün ve gün başına 5.000 kimlik okunur', async () => {
    const cok = Array.from({ length: 6000 }, (_, i) => i + 1);
    const l = await tazele([{ gun: bugun(), malzemeler: cok }, ...Array.from({ length: 6 }, (_, i) => ({ gun: addDays(bugun(), -(i + 1)), malzemeler: [1] })), { gun: addDays(bugun(), -9), malzemeler: [2] }]);
    expect(l.faturaUyarisi!.malzemeler).toHaveLength(5000);
    expect(saklanan()!.faturaKalemleri as Gun[]).toHaveLength(7);
  });
});

describe('girişin günü', () => {
  const acikGun = async (date: string) => {
    const { db, schema } = await import('../server/db/client');
    const { ulid } = await import('../server/lib/ids');
    const { eq } = await import('drizzle-orm');
    const id = ulid();
    db.insert(schema.businessDays).values({ id, date, zNo: 900, openedAt: Date.now() - 3600_000, openingCash: 0 }).run();
    return () => db.delete(schema.businessDays).where(eq(schema.businessDays.id, id)).run();
  };

  it('açık gün dünse dünün malzemeleri; unutulmuş eski açık gün sayılmaz, bugününkiler', async () => {
    const takvim = businessDate(Date.now());
    const alan = [{ gun: takvim, malzemeler: [57] }, { gun: addDays(takvim, -1), malzemeler: [12] }];
    let kapat = await acikGun(addDays(takvim, -1));
    try {
      expect((await tazele(alan)).faturaUyarisi).toEqual({ gun: addDays(takvim, -1), malzemeler: [12] });
    } finally {
      kapat();
    }
    kapat = await acikGun(addDays(takvim, -3));
    try {
      expect((await tazele(alan)).faturaUyarisi).toEqual({ gun: takvim, malzemeler: [57] });
    } finally {
      kapat();
    }
  });

  it('açık duran ekran günü saklanan listeden yeniler: gün açılıp kapanınca yeni günün malzemeleri, panele istek gitmez', async () => {
    const takvim = businessDate(Date.now());
    const uyari = () => h.ok<Pick<StokMalzemeListesi, 'faturaUyarisi'>>('mudur', 'GET', UYARI);
    let kapat = await acikGun(addDays(takvim, -1));
    try {
      await tazele([{ gun: takvim, malzemeler: [57] }, { gun: addDays(takvim, -1), malzemeler: [12] }]);
      const n = istekler.length;
      expect(await uyari()).toEqual({ faturaUyarisi: { gun: addDays(takvim, -1), malzemeler: [12] } });
      kapat();
      expect(await uyari()).toEqual({ faturaUyarisi: { gun: takvim, malzemeler: [57] } });
      kapat = await acikGun(takvim);
      // Liste 5 dakikadan eskiyken de yalnız saklanandan
      eskit();
      expect(await uyari()).toEqual({ faturaUyarisi: { gun: takvim, malzemeler: [57] } });
      expect(istekler.length).toBe(n);
    } finally {
      kapat();
    }
  });

  it('günü yenileyen uçta o günün kaydı ya da liste yoksa alan yok; panel kapalıyken de yanıt gelir', async () => {
    panel = 'kopuk';
    const n = istekler.length;
    expect(await h.ok('mudur', 'GET', UYARI)).toEqual({});
    panel = 'acik';
    await tazele([{ gun: addDays(bugun(), -5), malzemeler: [57] }]);
    expect(await h.ok('mudur', 'GET', UYARI)).toEqual({});
    await tazele(undefined);
    expect(await h.ok('mudur', 'GET', UYARI)).toEqual({});
    expect(istekler.length).toBe(n + 2);
  });

  it('gün her yanıtta yeniden bulunur: saklanan liste 05:00\'ten sonra yeni günü verir, o gün listede yoksa uyarı yok', async () => {
    const G = addDays(businessDate(Date.now()), 1);
    const an = (saat: string, gun = addDays(G, 1)) => Date.parse(`${gun}T${saat}:00+03:00`);
    vi.useFakeTimers({ toFake: ['Date'], now: an('04:58') });
    // Panel gün dönmeden sordu: G ve önceki gün
    faturaKalemleri = [{ gun: G, malzemeler: [57] }, { gun: addDays(G, -1), malzemeler: [12] }];
    expect((await mod.malzemeListesi()).faturaUyarisi).toEqual({ gun: G, malzemeler: [57] });
    vi.setSystemTime(an('05:01'));
    const n = istekSayisi();
    expect(await mod.malzemeListesi()).not.toHaveProperty('faturaUyarisi');
    expect(istekSayisi()).toBe(n);
    // Aynı saklanan listede yeni gün varsa onun malzemeleri
    settings.setSyncState('stok.malzemeler', { ...saklanan(), faturaKalemleri: [{ gun: addDays(G, 1), malzemeler: [12] }, { gun: G, malzemeler: [57] }] });
    expect((await mod.malzemeListesi()).faturaUyarisi).toEqual({ gun: addDays(G, 1), malzemeler: [12] });
  });
});

describe('uyarı hiçbir durumda durdurmaz', () => {
  it.each(['hata', 'kopuk'] as const)('panel %s: saklanan liste nedeniyle, uyarı saklanan günden', async (durum) => {
    await tazele([{ gun: bugun(), malzemeler: [57] }]);
    eskit();
    panel = durum;
    const l = await al();
    expect(l.hata).toBeTruthy();
    expect(l.items).toHaveLength(2);
    expect(l.faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57] });
  });

  it('hiç liste yokken 503, panel ucu yokken (404) not: bugünkü gibi, uyarı alanı yok', async () => {
    panel = 'hata';
    expect((await h.call('mudur', 'GET', YOL)).status).toBe(503);
    panel = 'eski';
    mod.stokListesiniUnut();
    const l = await al();
    expect(l).toMatchObject({ eskiPanel: true, hata: STOK_METIN.eskiPanel });
    expect(l).not.toHaveProperty('faturaUyarisi');
  });

  it('uyarılı malzemenin girişi uyarısızınkiyle bayt bayt aynı: gövde, giden kutusu, denetim kaydı', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const gir = async () => {
      const anahtar = stokAnahtari();
      const r = await h.call<StokGirisSatiri>('mudur', 'POST', '/sync/lafmaliyet/stok/giris', { anahtar, kalemler: [{ malzeme: 57, miktar: 2, birim: 'KG', carpan: 1000 }], tedarikci: null, not: null });
      const iz = (x: unknown) => JSON.stringify(x).replaceAll(anahtar, 'ANAHTAR');
      const kutu = db.select().from(schema.outbox).where(eq(schema.outbox.dedupeKey, `stok:${anahtar}`)).get()!;
      const denetim = db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, anahtar)).all();
      return {
        status: r.status,
        durum: r.json.durum,
        govde: istekler.filter((c) => c.url.pathname === GIRIS).at(-1)!.raw.replaceAll(anahtar, 'ANAHTAR'),
        yol: istekler.filter((c) => c.url.pathname === GIRIS).at(-1)!.url.search,
        kutu: iz([kutu.target, kutu.kind, kutu.payload, kutu.lastError, kutu.response]),
        denetim: iz(denetim.map((a) => [a.action, a.severity, a.message, a.data])),
      };
    };
    await tazele(undefined);
    const uyarisiz = await gir();
    await tazele([{ gun: bugun(), malzemeler: [57] }, { gun: dun(), malzemeler: [57] }]);
    const uyarili = await gir();
    expect(uyarisiz).toMatchObject({ status: 200, durum: 'gonderildi', yol: '?sube=marina' });
    expect(uyarili).toEqual(uyarisiz);
    expect(uyarili.govde).not.toMatch(/fatura/i);
  });

  it('istemcinin gönderdiği fazladan uyarı alanı panele geçmez', async () => {
    await tazele([{ gun: bugun(), malzemeler: [57] }]);
    const r = await h.call('mudur', 'POST', '/sync/lafmaliyet/stok/giris', { anahtar: stokAnahtari(), kalemler: [{ malzeme: 57, miktar: 1, birim: 'KG', carpan: 1000 }], faturaUyarisi: true });
    expect(r.status).toBe(200);
    const b = JSON.parse(istekler.filter((c) => c.url.pathname === GIRIS).at(-1)!.raw) as Record<string, unknown>;
    expect(Object.keys(b).sort()).toEqual(['anahtar', 'gun', 'kalemler', 'kisi', 'sube']);
  });
});

describe('kim görür', () => {
  it('yalnız stok.yonet: kasiyer, garson 403 alır; hata metni malzeme ve gün söylemez', async () => {
    await tazele([{ gun: bugun(), malzemeler: [57] }]);
    for (const kim of ['kasa', 'garson']) {
      for (const yol of [YOL, UYARI]) {
        const r = await h.call<Record<string, unknown>>(kim, 'GET', yol);
        expect(r.status).toBe(403);
        expect(JSON.stringify(r.json)).not.toMatch(/57|fatura|Çekirdek/i);
        expect(r.json).not.toHaveProperty('faturaUyarisi');
      }
      const son = await h.call(kim, 'GET', '/sync/status');
      expect(JSON.stringify(son.json)).not.toMatch(/faturaKalemleri|faturaUyarisi/);
    }
    expect((await al('patron')).faturaUyarisi).toEqual({ gun: bugun(), malzemeler: [57] });
  });
});

describe('önceki sürüme dönüş', () => {
  it('0.131.0\'ın okuyuşu yeni kaydı açar: bildiği alanlar aynı, uyarı alanı yok sayılır', async () => {
    await tazele([{ gun: bugun(), malzemeler: [57] }]);
    // 0.131.0 `saklananListe`: yalnız bildiği alanları kopyalar
    const eskiOkuyus = (l: StokMalzemeListesi | null, sube: string) => (l && l.sube === sube && Array.isArray(l.items) ? { at: l.at, sube: l.sube, faturali: !!l.faturali, items: l.items } : null);
    const l = eskiOkuyus(settings.getSyncState<StokMalzemeListesi>('stok.malzemeler'), 'marina')!;
    expect(l).toEqual({ at: expect.any(Number), sube: 'marina', faturali: true, items: ORNEK });
    // İleri dönünce: alanı olmayan kayıt uyarısız açılır, ilk çekime dek
    settings.setSyncState('stok.malzemeler', l);
    const n = istekSayisi();
    const y = await al();
    expect(istekSayisi()).toBe(n);
    expect(y.items).toHaveLength(2);
    expect(y).not.toHaveProperty('faturaUyarisi');
  });
});
