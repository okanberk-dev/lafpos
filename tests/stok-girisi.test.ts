import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { STOK_METIN, stokAnahtari, type StokGirisSatiri, type StokMalzemeListesi } from '@shared/stok-girisi';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';
import { type Harness, startApp } from './harness';

/**
 * Kasadan mal girişi (ST1-4k; server/sync/stok-girisi.ts, docs/03-ENTEGRASYON.md §4.14; panelin sözleşmesi
 * docs/ASILPOS.md › "Kasadan mal girişi (ST1-4b)"). Kasa sunucusu girişi gün sonuyla aynı imzayla panele yazar; tutar
 * gitmez; ağ kesikse giriş kuyrukta bekler ve aynı anahtarla yeniden denenir (panel tekrar der, ikinci kayıt yok); kalıcı
 * ret yeniden denenmez; yalnız `stok.yonet`; gün sonunun giden kutusu bu kayıtlara dokunmaz.
 */

const SECRET = 's'.repeat(48);
const LISTE = '/api/panel/pos/stok/malzemeler';
const GIRIS = '/api/panel/pos/stok/giris';

interface PanelCall {
  method: string;
  url: URL;
  raw: string;
  body: Record<string, unknown> | null;
  headers: IncomingMessage['headers'];
}

let h: Harness;
let server: Server;
let base = '';
const calls: PanelCall[] = [];
const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
/** Panelin yazdığı anahtarlar (tekrar her denetimden önce yanıtlanır) */
const yazilan = new Set<string>();
let girisQueue: ((c: PanelCall, res: ServerResponse) => void)[] = [];
let listeHook: ((c: PanelCall, res: ServerResponse) => void) | null = null;
let mod: typeof import('../server/sync/stok-girisi');

const panelGiris = (c: PanelCall, res: ServerResponse) => {
  const b = c.body as { anahtar: string; kalemler: unknown[] };
  const tekrar = yazilan.has(b.anahtar);
  yazilan.add(b.anahtar);
  json(res, 200, { ok: true, kayit: b.kalemler.length, tekrar });
};
const listeOrnek = { version: 1, now: new Date().toISOString(), faturali: true, items: [
  { id: 12, name: 'Süt', category: 'Süt ürünleri', units: [{ unit: 'LT', factor: 1000 }, { unit: 'ml', factor: 1 }] },
  { id: 30, name: 'Kahve çekirdeği', category: 'Kahve', units: [{ unit: 'KG', factor: 1000 }, { unit: 'gr', factor: 1 }] },
] };

function signedOk(c: PanelCall): boolean {
  const ts = Number(c.headers[TIMESTAMP_HEADER]);
  const sig = String(c.headers[SIGNATURE_HEADER] ?? '');
  return sig === `v1=${sign(SECRET, { timestamp: ts, method: c.method, url: c.url, body: c.raw })}` && Math.abs(Date.now() / 1000 - ts) < 300;
}

const girisCalls = () => calls.filter((c) => c.url.pathname === GIRIS);
const giris = (who: string, body: Record<string, unknown>) => h.call<StokGirisSatiri & { error?: string; code?: string }>(who, 'POST', '/sync/lafmaliyet/stok/giris', body);
const sut = (miktar = 2) => ({ malzeme: 12, miktar, birim: 'LT', carpan: 1000 });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', base);
      let body: Record<string, unknown> | null = null;
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        body = null;
      }
      const call: PanelCall = { method: req.method ?? 'GET', url, raw, body, headers: req.headers };
      calls.push(call);
      if (url.pathname === LISTE) return listeHook ? listeHook(call, res) : json(res, 200, listeOrnek);
      if (url.pathname === GIRIS) return (girisQueue.shift() ?? panelGiris)(call, res);
      if (url.pathname === '/api/pos/gun') return json(res, 200, { ok: true, date: body?.date, lines: 0, matched: 0, unmatched: [], counted: true });
      json(res, 404, { error: 'not_found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  h = await startApp({ LAFMALIYET_URL: base, LAFMALIYET_SYNC_SECRET: SECRET });
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, liveSince: Date.now() - 86400_000, okcProvider: 'kapali' });
  mod = await import('../server/sync/stok-girisi');
}, 60_000);
afterAll(async () => {
  h.cleanup();
  await new Promise((r) => server.close(r));
});
beforeEach(async () => {
  girisQueue = [];
  listeHook = null;
  mod.stokListesiniUnut();
  await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
});

describe('malzeme listesi', () => {
  it('imzalı GET, şube sorguda; faturalı işareti ve birimler gelir, fiyat yok', async () => {
    mod.stokListesiniUnut();
    const before = calls.length;
    const l = await h.ok<StokMalzemeListesi>('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    const get = calls.slice(before).find((c) => c.url.pathname === LISTE)!;
    expect(get.method).toBe('GET');
    expect(get.url.searchParams.get('sube')).toBe('marina');
    expect(signedOk(get)).toBe(true);
    expect(l.faturali).toBe(true);
    expect(l.items.map((i) => i.name)).toEqual(['Süt', 'Kahve çekirdeği']);
    expect(l.items[0]!.units[0]).toEqual({ unit: 'LT', factor: 1000 });
  });

  it('taze liste saklanır: ikinci açılış panele gitmez; panele ulaşılamazsa saklanan liste nedeniyle döner', async () => {
    const n = calls.filter((c) => c.url.pathname === LISTE).length;
    await h.ok('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    expect(calls.filter((c) => c.url.pathname === LISTE).length).toBe(n);
    // Yenile 15 sn'den sık panele gitmez; süre geçmiş gibi listeyi eskitip panel 500 verince saklanan döner
    const { setSyncState, getSyncState } = await import('../server/lib/settings');
    setSyncState('stok.malzemeler', { ...getSyncState<StokMalzemeListesi>('stok.malzemeler')!, at: 0 });
    listeHook = (_c, res) => json(res, 500, { error: 'server_error' });
    mod.stokListesiniUnut({ yalnizSayac: true });
    const l = await h.ok<StokMalzemeListesi>('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    expect(l.items).toHaveLength(2);
    expect(l.hata).toMatch(/HTTP 500/);
  });

  it('eski panel (404): ekran notu gösterir, liste saklanmaz', async () => {
    mod.stokListesiniUnut();
    listeHook = (_c, res) => json(res, 404, { error: 'not_found' });
    const l = await h.ok<StokMalzemeListesi>('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    expect(l.eskiPanel).toBe(true);
    expect(l.items).toEqual([]);
    const r = await giris('mudur', { anahtar: stokAnahtari(), kalemler: [sut()] });
    expect(r.status).toBe(409);
  });

  it('başka şube (409 wrong_branch) açık metinle', async () => {
    mod.stokListesiniUnut();
    listeHook = (_c, res) => json(res, 409, { error: 'wrong_branch', sube: 'marina', expected: 'tuzla' });
    const r = await h.call<{ error: string; code: string }>('mudur', 'GET', '/sync/lafmaliyet/stok/malzemeler');
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('wrong_branch');
    expect(r.json.error).toMatch(/"tuzla"/);
  });
});

describe('giriş', () => {
  it('imzalı POST: şube, gün, anahtar, kişi ve kalemler; tutar yok; panele yazıldı ve denetim kaydında', async () => {
    const anahtar = stokAnahtari();
    const before = girisCalls().length;
    const r = await giris('mudur', { anahtar, kalemler: [sut(2), { malzeme: 30, miktar: 500, birim: 'gr', carpan: 1 }], tedarikci: '  Toptancı ', not: '' });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ durum: 'gonderildi', anahtar, kalemler: [{ ad: 'Süt', miktar: 2, birim: 'LT' }, { ad: 'Kahve çekirdeği', miktar: 500, birim: 'gr' }], tedarikci: 'Toptancı', not: null, hata: null });
    const post = girisCalls().slice(before);
    expect(post).toHaveLength(1);
    expect(signedOk(post[0]!)).toBe(true);
    expect(post[0]!.url.searchParams.get('sube')).toBe('marina');
    const b = post[0]!.body!;
    expect(Object.keys(b).sort()).toEqual(['anahtar', 'gun', 'kalemler', 'kisi', 'sube', 'tedarikci']);
    expect(b).toMatchObject({ sube: 'marina', anahtar, tedarikci: 'Toptancı', kalemler: [sut(2), { malzeme: 30, miktar: 500, birim: 'gr', carpan: 1 }] });
    expect(b.gun).toBe(mod.girisGunu());
    expect(typeof b.kisi).toBe('string');
    expect(JSON.stringify(b)).not.toMatch(/tutar|amount|fiyat/);
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const a = db.select().from(schema.auditLog).where(eq(schema.auditLog.entityId, anahtar)).get();
    expect(a?.action).toBe('stok.giris');
  });

  it('aynı anahtarla ikinci basış ikinci kayıt açmaz, panele yeniden gitmez', async () => {
    const anahtar = stokAnahtari();
    await giris('mudur', { anahtar, kalemler: [sut()] });
    const n = girisCalls().length;
    const r = await giris('mudur', { anahtar, kalemler: [sut()] });
    expect(r.json).toMatchObject({ durum: 'gonderildi', kalemler: [{ miktar: 2 }] });
    expect(girisCalls().length).toBe(n);
    expect(mod.sonGirisler().filter((g) => g.anahtar === anahtar)).toHaveLength(1);
  });

  it('aynı anahtarla başka içerik: ilk giriş kalır, değişiklik sessizce yutulmaz (409)', async () => {
    const anahtar = stokAnahtari();
    await giris('mudur', { anahtar, kalemler: [sut(2)] });
    const n = girisCalls().length;
    const r = await giris('mudur', { anahtar, kalemler: [sut(3)] });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('stok_ayni_anahtar');
    expect(girisCalls().length).toBe(n);
  });

  it('ağ kesik ya da zaman aşımı: giriş kuyrukta bekler, aynı anahtarla yeniden denenir; panel tekrar der, ikinci kayıt yok', async () => {
    const anahtar = stokAnahtari();
    // İlk denemede panel yazdı ama yanıt yolda kaldı (bağlantı koptu)
    girisQueue.push((c, res) => {
      yazilan.add((c.body as { anahtar: string }).anahtar);
      res.destroy();
    });
    const r = await giris('mudur', { anahtar, kalemler: [sut()] });
    expect(r.json.durum).toBe('bekliyor');
    expect(r.json.hata).toBeTruthy();
    expect(r.json.sonraki).toBeGreaterThan(Date.now());
    // Vakti gelmeden dakikalık iş göndermez
    const n = girisCalls().length;
    await mod.stokKuyrugunuGonder();
    expect(girisCalls().length).toBe(n);
    // Şimdi dene: aynı anahtar, panel tekrar
    const d = await h.ok<{ girisler: StokGirisSatiri[] }>('mudur', 'POST', '/sync/lafmaliyet/stok/simdi-dene');
    expect(d.girisler.find((g) => g.anahtar === anahtar)?.durum).toBe('gonderildi');
    const ikisi = girisCalls().filter((c) => (c.body as { anahtar: string }).anahtar === anahtar);
    expect(ikisi).toHaveLength(2);
    expect(ikisi[1]!.body).toEqual(ikisi[0]!.body);
  });

  it('kalıcı ret (400 gün): kendiliğinden yeniden denenmez, Şimdi dene de göndermez; neden yazılı', async () => {
    const anahtar = stokAnahtari();
    girisQueue.push((_c, res) => json(res, 400, { error: 'invalid', field: 'gun' }));
    const r = await giris('mudur', { anahtar, kalemler: [sut()] });
    expect(r.json).toMatchObject({ durum: 'reddedildi', hata: STOK_METIN.gunGecti, sonraki: null });
    const n = girisCalls().length;
    await h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/simdi-dene');
    await mod.stokKuyrugunuGonder();
    expect(girisCalls().length).toBe(n);
  });

  it('kalıcı ret (400 dönem, panelin mühürlü stok dönemi): gün reddiyle aynı yol; kendi metni, yeniden denenmez, listede nedeniyle durur', async () => {
    const anahtar = stokAnahtari();
    girisQueue.push((_c, res) => json(res, 400, { error: 'invalid', field: 'donem' }));
    const r = await giris('mudur', { anahtar, kalemler: [sut()] });
    expect(r.json).toMatchObject({ durum: 'reddedildi', hata: STOK_METIN.donem, sonraki: null });
    // Kasa tarih seçtirmez: metin yeniden girişi kasada değil, panelde bugünün tarihiyle önerir
    expect(STOK_METIN.donem).toMatch(/yeniden girmeyin/);
    expect(STOK_METIN.donem).toMatch(/Asil yönetim panelinde .*bugünün tarihiyle/);
    const n = girisCalls().length;
    await h.ok('mudur', 'POST', '/sync/lafmaliyet/stok/simdi-dene');
    await mod.stokKuyrugunuGonder();
    expect(girisCalls().length).toBe(n);
    // Sessizce kaybolmaz: Son girişler'de "Gönderilemedi" ve nedeniyle kalır
    const l = await h.ok<{ girisler: StokGirisSatiri[] }>('mudur', 'GET', '/sync/lafmaliyet/stok/girisler');
    expect(l.girisler.find((g) => g.anahtar === anahtar)).toMatchObject({ durum: 'reddedildi', hata: STOK_METIN.donem, sonraki: null });
  });

  it('400 alanına göre metin: dönem yeni; gün, malzeme, birim ve bilinmeyen alan eskisi gibi, hepsi kalıcı', () => {
    const ret = (field?: string) => mod.stokYaniti(400, field === undefined ? { error: 'invalid' } : { error: 'invalid', field }, null, 1);
    const yil = 365 * 86400_000;
    expect(ret('donem')).toEqual({ ok: false, metin: STOK_METIN.donem, bekle: yil, kalici: true });
    expect(ret('gun')).toEqual({ ok: false, metin: STOK_METIN.gunGecti, bekle: yil, kalici: true });
    expect(ret('malzeme')).toEqual({ ok: false, metin: STOK_METIN.malzeme, bekle: yil, kalici: true });
    expect(ret('kalemler.0.malzeme')).toEqual({ ok: false, metin: STOK_METIN.malzeme, bekle: yil, kalici: true });
    expect(ret('birim')).toEqual({ ok: false, metin: STOK_METIN.birim, bekle: yil, kalici: true });
    expect(ret('fatura')).toEqual({ ok: false, metin: 'Asil yönetim paneli girişi kabul etmedi (alan: fatura)', bekle: yil, kalici: true });
    expect(ret()).toEqual({ ok: false, metin: 'Asil yönetim paneli girişi kabul etmedi', bekle: yil, kalici: true });
  });

  it('429: Retry-After kadar bekler; 401 saatte bir', () => {
    const r = mod.stokYaniti(429, { error: 'rate_limited' }, '60', 1);
    expect(r).toMatchObject({ ok: false, bekle: 60_000, kalici: false });
    expect(mod.stokYaniti(401, { error: 'unauthorized' }, null, 1)).toMatchObject({ ok: false, bekle: 3600_000, kalici: false });
    expect(mod.stokYaniti(200, { ok: true, kayit: 1, tekrar: true }, null, 1)).toEqual({ ok: true });
    expect(mod.stokYaniti(200, '<html>', null, 1)).toMatchObject({ ok: false, kalici: false });
    expect(mod.stokYaniti(400, { error: 'invalid', field: 'birim' }, null, 1)).toMatchObject({ ok: false, kalici: true, metin: STOK_METIN.birim });
  });

  it('listede olmayan malzeme ya da birim kasada reddedilir, panele gitmez', async () => {
    const n = girisCalls().length;
    const a = await giris('mudur', { anahtar: stokAnahtari(), kalemler: [{ malzeme: 99, miktar: 1, birim: 'KG', carpan: 1000 }] });
    expect(a.status).toBe(422);
    const b = await giris('mudur', { anahtar: stokAnahtari(), kalemler: [{ malzeme: 12, miktar: 1, birim: 'LT', carpan: 1 }] });
    expect(b.status).toBe(422);
    const c = await giris('mudur', { anahtar: stokAnahtari(), kalemler: [sut(0)] });
    expect(c.status).toBe(422);
    const d = await giris('mudur', { anahtar: 'kisa', kalemler: [sut()] });
    expect(d.status).toBe(422);
    expect(girisCalls().length).toBe(n);
  });

  it('yalnız stok.yonet: kasiyer ve garson giremez, listeyi de alamaz', async () => {
    for (const who of ['kasa', 'garson']) {
      expect((await giris(who, { anahtar: stokAnahtari(), kalemler: [sut()] })).status).toBe(403);
      expect((await h.call(who, 'GET', '/sync/lafmaliyet/stok/malzemeler')).status).toBe(403);
      expect((await h.call(who, 'GET', '/sync/lafmaliyet/stok/girisler')).status).toBe(403);
    }
  });

  it('gün sonunun giden kutusu mal girişi kayıtlarına dokunmaz (eski sürüm de bu hedefi okumaz)', async () => {
    girisQueue.push((_c, res) => json(res, 502, { error: 'bad_gateway' }));
    const anahtar = stokAnahtari();
    await giris('mudur', { anahtar, kalemler: [sut()] });
    const { flushOutbox } = await import('../server/sync/lafmaliyet');
    const before = calls.length;
    await flushOutbox();
    expect(calls.slice(before).some((c) => c.raw.includes(anahtar))).toBe(false);
  });

  it('kurulum modunda giriş gönderilmez', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ demoMode: true });
    try {
      const r = await giris('mudur', { anahtar: stokAnahtari(), kalemler: [sut()] });
      expect(r.status).toBe(409);
      expect((r.json as { code?: string }).code).toBe('training_mode');
    } finally {
      updateSettings({ demoMode: false });
    }
  });
});
