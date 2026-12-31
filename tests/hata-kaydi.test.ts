import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Kasaya hata kaydı (HK1; server/lib/hata-kaydi.ts): sunucunun 500'leri, sürecin yakalanmamış hataları ve ekranın
 * bildirdikleri `error_log`'a yazılır; Yönetim › Hata kaydı (ayar yetkisi) okur. Kayıt hiç fırlatmaz, gizli görünen
 * değerleri maskeler, aynı hatayı birleştirir, ekran bildirimini süzer ve en çok 500 satır tutar
 */
let h: Harness;
let lib: typeof import('../server/lib/hata-kaydi');
let db: typeof import('../server/db/client');

beforeAll(async () => {
  h = await startApp();
  lib = await import('../server/lib/hata-kaydi');
  db = await import('../server/db/client');
});
afterAll(() => h.cleanup());
beforeEach(() => {
  db.db.delete(db.schema.errorLog).run();
  lib.ekranSuzgeciniSifirla();
});

const satirlar = () => db.db.select().from(db.schema.errorLog).all();

describe('hata kaydı', () => {
  it('maskeler: adresteki anahtar sorgusu, Bearer belirteci ve uzun belirteç dizileri', () => {
    const m = lib.maskele('GET https://x.test/a?token=abc123&b=1 Bearer eyJhbGciOi.xyz anahtar ' + 'A'.repeat(40));
    expect(m).toContain('token=…');
    expect(m).toContain('b=1');
    expect(m).toContain('Bearer …');
    expect(m).not.toContain('abc123');
    expect(m).not.toContain('A'.repeat(40));
  });

  it('maskeler: e-posta, telefon, kart numarası, adresteki parola ve anahtar adlı sorgular; sürüm, tarih, IP ve yığın satırı kalır', () => {
    const m = lib.maskele('kart 4111 1111 1111 1111 tel +90 (532) 123-45-67 ve 0532 123 45 67. e-posta ayse.yilmaz@ornek.com.tr https://kul:gizli1@x.test/a?apiKey=abc9&access_token=def9&b=1');
    for (const x of ['4111', '123-45-67', '123 45 67', 'ayse.yilmaz', 'ornek.com', 'gizli1', 'abc9', 'def9']) expect(m).not.toContain(x);
    expect(m).toContain('b=1');
    const kalir = 'AsilPOS 0.24.0 · 2026-12-04 10:15 · 192.168.1.50:9100 · at a (app.js:12:345) · render@http://192.168.1.50:3000/assets/a.js:1:2';
    expect(lib.maskele(kalir)).toBe(kalir);
  });

  it('veritabanı hatasının parametreleri (müşteri adı, telefon) ne iletiye ne yığına yazılır', () => {
    const e = new Error('Failed query: insert into "customers" ("name", "phone") values (?, ?)\nparams: Ayşe Yılmaz,05321234567\nikinci satır');
    lib.sunucuHatasi('POST', '/api/customers', e);
    const [s] = satirlar();
    expect(s!.ileti).toContain('insert into "customers"');
    // İlk satır uyarının kodu ve sürüm, sonra yığın (iletisiz)
    expect(s!.ayrinti).toMatch(/^K-900[^\n]*\nat /);
    // Kaydın kendi damgaları dışında her sütun: damganın haneleri arasında "0532" rastlantıyla geçebilir
    const { at: _at, sonAt: _sonAt, ...yazilan } = s!;
    expect(yazilan).toHaveProperty('ileti');
    expect(JSON.stringify(yazilan)).not.toMatch(/Ayşe|0532|ikinci satır/);
  });

  it('aynı hata 10 dakika içinde birleşir; farklı yer ayrı satır; ileti kırpılır', () => {
    const t0 = 1_765_000_000_000;
    expect(lib.hataKaydet({ kaynak: 'sunucu', ileti: 'Error: patladı', yer: 'GET /api/x', at: t0 })).toEqual(expect.any(Number));
    // Birleşen hata var olan satırın numarasını döner
    expect(lib.hataKaydet({ kaynak: 'sunucu', ileti: 'Error: patladı', yer: 'GET /api/x', at: t0 + 60_000 })).toBe(satirlar()[0]!.id);
    lib.hataKaydet({ kaynak: 'sunucu', ileti: 'Error: patladı', yer: 'GET /api/y', at: t0 + 60_000 });
    lib.hataKaydet({ kaynak: 'sunucu', ileti: 'Error: patladı', yer: 'GET /api/x', at: t0 + 30 * 60_000 });
    lib.hataKaydet({ kaynak: 'ekran', ileti: 'x'.repeat(2000), at: t0 });
    const r = satirlar();
    expect(r).toHaveLength(4);
    expect(r[0]).toMatchObject({ sayi: 2, sonAt: t0 + 60_000, yer: 'GET /api/x' });
    expect(r.find((s) => s.kaynak === 'ekran')!.ileti.length).toBeLessThanOrEqual(500);
  });

  it('en çok 500 satır: eskisi silinir', () => {
    for (let i = 0; i < 510; i++) lib.hataKaydet({ kaynak: 'sunucu', ileti: `hata ${i}`, at: 1_000 + i });
    const r = satirlar();
    expect(r).toHaveLength(500);
    expect(r.some((s) => s.ileti === 'hata 0')).toBe(false);
    expect(r.some((s) => s.ileti === 'hata 509')).toBe(true);
  });

  it('beklenmeyen sunucu hatası 500 döner ve kayda düşer (yöntem ve yol, sorgusuz; yığın kırpılmış)', async () => {
    // app.onError'un 500 kolu aynı işlevi çağırır (aşağıdaki kaynak testi); burada işlevin kendisi bir Hono uygulamasında
    const { Hono } = await import('hono');
    const ayri = new Hono();
    ayri.onError((err, c) => {
      lib.sunucuHatasi(c.req.method, c.req.path, err);
      return c.json({ error: 'x' }, 500);
    });
    ayri.get('/api/patla', () => {
      throw new Error('deneme patlaması');
    });
    expect((await ayri.request('/api/patla?token=gizli123')).status).toBe(500);
    const r = satirlar();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ kaynak: 'sunucu', ileti: 'Error: deneme patlaması', yer: 'GET /api/patla' });
    expect(JSON.stringify(r)).not.toContain('gizli123');
    expect(r[0]!.ayrinti ?? '').not.toMatch(/^Error:/);
  });

  it('app.onError beklenmeyen hatayı kaydeder (kaynakta)', () => {
    const kod = readFileSync(join(__dirname, '../server/app.ts'), 'utf8');
    const kol = kod.slice(kod.indexOf("console.error('[hata]'"), kod.indexOf("code: 'internal'"));
    expect(kol).toContain('sunucuHatasi(c.req.method, c.req.path, err)');
    const giris = readFileSync(join(__dirname, '../server/index.ts'), 'utf8');
    // Yalnız izler: çökme davranışı değişmez (uncaughtException ya da unhandledRejection dinleyicisi eklenmez)
    expect(giris).toContain("process.on('uncaughtExceptionMonitor'");
    expect(giris).not.toMatch(/process\.on\('(uncaughtException|unhandledRejection)'/);
  });

  it('ekran bildirimi: oturumsuz kabul, sorgu atılır, kötü gövde 400, büyük gövde 413, 10 dakikada en çok 30', async () => {
    const r1 = await h.call('', 'POST', '/hata', { ileti: 'TypeError: x is undefined', yer: '/masalar?ara=ayşe#a', yigin: 'TypeError: x\n    at a (app.js:1:2)', fazla: 'atılır' });
    expect(r1.status).toBe(200);
    const s = satirlar();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kaynak: 'ekran', yer: '/masalar', ayrinti: 'K-901\nat a (app.js:1:2)' });
    for (const kotu of [{}, { ileti: '' }, { ileti: 42 }, 'metin']) expect((await h.call('', 'POST', '/hata', kotu)).status).toBe(400);
    expect((await h.call('', 'POST', '/hata', { ileti: 'b'.repeat(9000) })).status).toBe(413);
    for (let i = 0; i < 40; i++) await h.call('', 'POST', '/hata', { ileti: `döngü ${i}` });
    expect(satirlar().filter((x) => x.ileti.startsWith('döngü')).length).toBe(29);
  });

  it('Yönetim › Hata kaydı: ayar yetkisiyle okunur, garson okuyamaz', async () => {
    lib.hataKaydet({ kaynak: 'surec', ileti: 'Error: süreç', yer: 'yakalanmamış hata' });
    const r = await h.ok<{ satirlar: { ileti: string }[]; son24: number }>('patron', 'GET', '/admin/hata-kaydi');
    expect(r.satirlar.map((x) => x.ileti)).toEqual(['Error: süreç']);
    expect(r.son24).toBe(1);
    expect((await h.call('garson', 'GET', '/admin/hata-kaydi')).status).toBe(403);
  });

  it('kayıt yazılamazsa fırlatmaz', () => {
    expect(lib.hataKaydet({ kaynak: 'sunucu', ileti: { toString: () => { throw new Error('x'); } } })).toEqual(expect.any(Number));
  });

  it('ekran tarafı: zararsız ve başka kökenden hata gönderilmez; aynı ileti dakikada bir, açılışta en çok 10', async () => {
    const { bildirimSuzgeci, gormezden } = await import('../shared/hata-suzgeci');
    const o = 'http://kasa.local';
    expect(gormezden('ResizeObserver loop completed with undelivered notifications.', null, o)).toBe(true);
    expect(gormezden('Script error.', null, o)).toBe(true);
    expect(gormezden('TypeError: x', 'chrome-extension://abc/x.js', o)).toBe(true);
    expect(gormezden('TypeError: x', 'http://kasa.local/assets/a.js', o)).toBe(false);
    const gec = bildirimSuzgeci();
    expect(gec('Hata A', 1000)).toBe('Hata A');
    expect(gec('Hata A', 2000)).toBeNull();
    expect(gec('Hata A', 70_000)).toBe('Hata A');
    let n = 2;
    for (let i = 0; i < 20; i++) if (gec(`Hata ${i}`, 80_000)) n++;
    expect(n).toBe(10);
    expect(gec('  ', 90_000)).toBeNull();
    const ekran = readFileSync(join(__dirname, '../src/lib/hata-kaydi.ts'), 'utf8');
    expect(ekran).toMatch(/if \(REMOTE \|\| DEMO/);
    expect(ekran).toContain('location.pathname');
  });
});
