import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Harness, startApp } from './harness';
import { kaynakOku, tsDosyalari } from './ileti-metinleri';

/**
 * Tanınmayan sunucu hatasının uyarısı (28 Aralık 2026): 500 gövdesi `error` ve `code`unu korur, `kod` (neden) ve `kayit`
 * (Hata kaydındaki satır) eklenir. Neden hatanın koduna ve adına bakılarak bulunur, iletisi yanıta hiç girmez
 */
let h: Harness;
let lib: typeof import('../server/lib/hata-kaydi');
let sinif: typeof import('../server/lib/uyari-sinifi');
let db: typeof import('../server/db/client');

beforeAll(async () => {
  h = await startApp();
  lib = await import('../server/lib/hata-kaydi');
  sinif = await import('../server/lib/uyari-sinifi');
  db = await import('../server/db/client');
}, 60_000);
afterAll(() => h.cleanup());
beforeEach(() => {
  db.db.delete(db.schema.errorLog).run();
  lib.ekranSuzgeciniSifirla();
});

const hata = (ileti: string, alan: Record<string, unknown> = {}, ad = 'Error') => Object.assign(new Error(ileti), { name: ad }, alan);
/** Drizzle'ın sardığı hata: asıl hata `cause`ta */
const sarili = (code: string) => hata('Failed query: insert into "orders" …', { cause: hata('x', { code }, 'SqliteError') }, 'DrizzleQueryError');

describe('sunucunun sınıflandırıcısı', () => {
  it.each([
    ['SQLITE_FULL', 'K-101'],
    ['ENOSPC', 'K-101'],
    ['SQLITE_BUSY', 'K-102'],
    ['SQLITE_BUSY_SNAPSHOT', 'K-102'],
    ['SQLITE_READONLY', 'K-102'],
    ['SQLITE_READONLY_DBMOVED', 'K-102'],
    ['SQLITE_CORRUPT', 'K-103'],
    ['SQLITE_NOTADB', 'K-103'],
    ['SQLITE_IOERR', 'K-103'],
    ['SQLITE_IOERR_WRITE', 'K-103'],
    ['SQLITE_CONSTRAINT_TRIGGER', 'K-900'],
    ['EACCES', 'K-900'],
  ])('%s → %s', (code, kod) => {
    expect(sinif.sunucuSinifi(hata('x', { code })).kod).toBe(kod);
    expect(sinif.sunucuSinifi(sarili(code)).kod).toBe(kod);
  });

  it('dışarıya giden isteğin ağ hatası ve zaman aşımı K-501; tanınmayan ve hata olmayan değer K-900', () => {
    expect(sinif.sunucuSinifi(new TypeError('fetch failed', { cause: hata('getaddrinfo ENOTFOUND', { code: 'ENOTFOUND' }) })).kod).toBe('K-501');
    expect(sinif.sunucuSinifi(new DOMException('zaman', 'TimeoutError')).kod).toBe('K-501');
    for (const v of [new TypeError('x is undefined'), 'düz metin', null, undefined, 42, { code: 42 }]) expect(sinif.sunucuSinifi(v).kod).toBe('K-900');
    // Kendine dönen neden zinciri
    const d = hata('döngü') as Error & { cause?: unknown };
    d.cause = d;
    expect(sinif.sunucuSinifi(d).kod).toBe('K-900');
  });

  it('"Kaydedilmedi" yalnız ucun tek işlemi geri alındıysa: başka yazma yarıda kalmış olabilir, dosya yazarken dolan diskte de söylenmez', async () => {
    const { tekIslem } = await import('../server/lib/tek-islem');
    const dolu = hata('x', { code: 'SQLITE_FULL' });
    expect(sinif.sunucuSinifi(dolu)).toEqual({ kod: 'K-101' });
    expect(() =>
      tekIslem(() => {
        throw dolu;
      }),
    ).toThrow(dolu);
    expect(sinif.sunucuSinifi(dolu)).toEqual({ kod: 'K-101', yazilmadi: true });
    expect(sinif.sunucuSinifi(hata('x', { code: 'ENOSPC' }))).toEqual({ kod: 'K-101' });
    expect(sinif.sunucuSinifi(hata('x', { code: 'SQLITE_BUSY' }))).toEqual({ kod: 'K-102' });
  });
});

describe('500 yanıtı ve hata kaydı', () => {
  async function uygulama() {
    const { env } = await import('../server/env');
    const { createApp } = await import('../server/app');
    const eski = env.webDist;
    env.webDist = `${eski}/yok`;
    try {
      return createApp();
    } finally {
      env.webDist = eski;
    }
  }

  it('gövde `kod` ve `kayit` taşır, hatanın iletisini taşımaz; satırın ilk ayrıntı satırı kod ve sürüm', async () => {
    const app = await uygulama();
    app.get('/__dene/ic', () => {
      throw new Error('gizli-ileti 0532 123 45 67');
    });
    app.get('/__dene/dolu', () => {
      throw hata('database or disk is full', { code: 'SQLITE_FULL' }, 'SqliteError');
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const r = await app.request('/__dene/ic');
      expect(r.status).toBe(500);
      const g = (await r.json()) as { kayit: number };
      expect(g).toEqual({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-900', kayit: expect.any(Number) });
      const satir = db.db.select().from(db.schema.errorLog).all()[0]!;
      expect(satir.id).toBe(g.kayit);
      expect(satir.ayrinti!.split('\n')[0]).toMatch(/^K-900( · \d+\.\d+\.\d+)?$/);
      expect(satir.ayrinti!.split('\n')[1]).toMatch(/^at /);
      // Aynı hata yeniden: aynı satır, aynı numara
      expect(await (await app.request('/__dene/ic')).json()).toMatchObject({ kayit: g.kayit });
      expect(await (await app.request('/__dene/dolu')).json()).toEqual({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-101', kayit: expect.any(Number) });
    } finally {
      err.mockRestore();
    }
  });

  it('hata kaydı yazılamazsa yanıt yine kodlu, kayıt numarasız', async () => {
    const app = await uygulama();
    app.get('/__dene/ic', () => {
      throw new Error('x');
    });
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ekle = vi.spyOn(db.db, 'insert').mockImplementation(() => {
      throw hata('database or disk is full', { code: 'SQLITE_FULL' });
    });
    try {
      expect(await (await app.request('/__dene/ic')).json()).toEqual({ error: 'Beklenmeyen bir hata oluştu', code: 'internal', kod: 'K-900' });
    } finally {
      ekle.mockRestore();
      err.mockRestore();
    }
  });

  it('gerçek dolu veritabanı: kayıt yazılmaz, yanıt K-101 ve "yazılmadı"', async (ctx) => {
    // Tarayıcı demosunun veritabanı bellekte: dolmaz ve hataya SQLite kodu vermez
    if (ctx.task.file.projectName === 'sqljs') ctx.skip();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const say = (t: string) => db.db.get<{ n: number }>(sql.raw(`select count(*) as n from ${t}`))!.n;
    const sq = db.sqlite as unknown as { pragma: (s: string, o?: { simple: boolean }) => number };
    // Boş sayfa kalmasın: dosya büyüyemez, ilk yeni sayfa gerçek SQLITE_FULL verir
    const sayfa = Number(sq.pragma('page_count', { simple: true }));
    sq.pragma(`max_page_count = ${sayfa}`);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      let son: { status: number; json: Record<string, unknown> } | null = null;
      let once = say('customers');
      for (let i = 0; i < 400 && !son; i++) {
        const r = await h.call<Record<string, unknown>>('kasa', 'POST', '/customers', { name: `Deneme ${i}`, note: 'x'.repeat(200) });
        if (r.status === 200) once = say('customers');
        else son = r;
      }
      expect(son?.status).toBe(500);
      expect(son!.json).toMatchObject({ code: 'internal', kod: 'K-101', yazilmadi: true });
      expect(say('customers')).toBe(once);
    } finally {
      sq.pragma('max_page_count = 1073741823');
      err.mockRestore();
    }
  });

  it('olmayan uç: 404 gövdesi aynı, kodu K-105', async () => {
    const r = await h.call('kasa', 'GET', '/boyle-bir-uc');
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ error: 'Böyle bir uç yok', code: 'not_found', kod: 'K-105' });
  });
});

describe('ekranın bildirdiği hata', () => {
  it('numara döner; kod ve sekmenin sürümü yalnız biçimi doğruysa ilk satıra yazılır', async () => {
    const r = await h.call<{ ok: true; yazildi: boolean; kayit: number }>('', 'POST', '/hata', { ileti: 'TypeError: a', yer: '/masalar', yigin: 'TypeError: a\n    at a (app.js:1:2)', kod: 'K-901', surum: '0.136.0' });
    expect(r.json).toEqual({ ok: true, yazildi: true, kayit: expect.any(Number) });
    const satir = (id: number) => db.db.select().from(db.schema.errorLog).all().find((s) => s.id === id)!;
    expect(satir(r.json.kayit).ayrinti).toBe('K-901 · 0.136.0\nat a (app.js:1:2)');
    const kotu = await h.call<{ kayit: number }>('', 'POST', '/hata', { ileti: 'TypeError: b', kod: 'K-999', surum: '<b>1</b>' });
    expect(satir(kotu.json.kayit).ayrinti).toBe('K-901');
  });
});

describe('eki yinelenen "bulunamadı" iletileri', () => {
  it('rol ve müşteri ekranı görseli', async () => {
    const rol = await h.call<{ error: string }>('patron', 'PUT', '/admin/roles/yok-boyle-rol', { permissions: [] });
    const gorsel = await h.call<{ error: string }>('', 'GET', '/public/display-image/yok');
    expect([rol.status, rol.json.error]).toEqual([404, 'Rol bulunamadı']);
    expect([gorsel.status, gorsel.json.error]).toEqual([404, 'Görsel bulunamadı']);
    // `notFound` eki kendisi koyar: hiçbir çağrı ikinci kez yazmaz
    for (const f of tsDosyalari('server')) expect(kaynakOku(f).text, f).not.toMatch(/notFound\((['"`])[^'"`]*bulunamadı\1\)/);
  });
});
