import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fitWithin, FOTO_FISI, FOTO_IPUCU, FOTO_METIN, fotoFisi, type FotoDurumu, type FotoSonucu } from '@shared/gun-fotografi';
import { sign, SIGNATURE_HEADER, TIMESTAMP_HEADER } from '../server/lib/signature';
import { type Harness, startApp } from './harness';

/**
 * Gün sonundan sonra yazarkasa fişinin fotoğrafı (GF1; server/sync/gun-fotografi.ts, docs/03-ENTEGRASYON.md §4.12;
 * panelin sözleşmesi docs/ASILPOS.md › "Kasanın gün sonu fotoğrafı"). Kasa sunucusu fotoğrafı gün sonuyla aynı imzayla
 * panele iletir; aynı fotoğrafın yeniden denemesi aynı `requestId`'yi taşır; eski panel (404) ve internet yok sade metin;
 * panelin hata kodları Türkçe metne eşlenir; kart Marina'da Pavo, Tuzla'da Beko metni ve sahibin ipucunu gösterir.
 */

const SECRET = 'g'.repeat(48);
const PATH = '/api/panel/pos/gun-fotografi';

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
/** Sahte panelin fotoğraf ucu (sırayla tüketilen yanıtlar; boşsa `fotoDefault`) */
let fotoQueue: ((c: PanelCall, res: ServerResponse) => void)[] = [];
const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};
let fotoDefault: (c: PanelCall, res: ServerResponse) => void;
let dayId = '';
let dayDate = '';
let mod: typeof import('../server/sync/gun-fotografi');

const okFoto = (c: PanelCall, res: ServerResponse, extra: Record<string, unknown> = {}) =>
  json(res, 200, { ok: true, date: (c.body as { date: string }).date, photoId: 7, yeni: true, durum: 'bagli', var: 1, okuma: 'sirada', ...extra });
const durumOf = (date: string, extra: Record<string, unknown> = {}) => ({
  version: 1,
  date,
  tur: 'kasa-okc',
  durum: 'acik',
  istenir: true,
  var: 0,
  etiket: 'Pavo gün sonu fişi',
  beko: false,
  sinir: { gunluk: 6, kalan: 6, bolum: 3 },
  ...extra,
});

/** Paneli imzayı doğrular gibi: isteğin kanonik metni kasanın anahtarıyla aynı imzayı vermeli */
function signedOk(c: PanelCall): boolean {
  const ts = Number(c.headers[TIMESTAMP_HEADER]);
  const sig = String(c.headers[SIGNATURE_HEADER] ?? '');
  return sig === `v1=${sign(SECRET, { timestamp: ts, method: c.method, url: c.url, body: c.raw })}` && Math.abs(Date.now() / 1000 - ts) < 300;
}

/** Küçük, geçerli başlıklı JPEG (sunucu yalnız sihirli baytlara bakar; görseli panel okur) */
const jpeg = (seed: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, seed & 0xff, 1, 2, 3, 4, 5, 6, 7, 8, 9]).toString('base64');
const fotoCalls = () => calls.filter((c) => c.url.pathname === PATH);
const send = (who: string, gorsel: string, id = dayId) => h.call<FotoSonucu & { error?: string; code?: string }>(who, 'POST', `/sync/lafmaliyet/gun/${id}/fotograf`, { gorsel });
const status = (who = 'kasa', id = dayId) => {
  mod.fotoDurumlariniUnut();
  return h.call<FotoDurumu & { code?: string }>(who, 'GET', `/sync/lafmaliyet/gun/${id}/fotograf`);
};

beforeAll(async () => {
  fotoDefault = okFoto;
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
      if (url.pathname === '/api/pos/gun') return json(res, 200, { ok: true, date: body?.date, lines: 0, matched: 0, unmatched: [], counted: true });
      if (url.pathname === PATH) {
        if (call.method === 'GET') return json(res, 200, durumOf(url.searchParams.get('date') ?? ''));
        const next = fotoQueue.shift() ?? fotoDefault;
        return next(call, res);
      }
      json(res, 404, { error: 'not_found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  h = await startApp({ LAFMALIYET_URL: base, LAFMALIYET_SYNC_SECRET: SECRET });
  const { updateSettings } = await import('../server/lib/settings');
  updateSettings({ demoMode: false, liveSince: Date.now() - 86400_000, okcProvider: 'kapali' });
  mod = await import('../server/sync/gun-fotografi');
  mod.fotoZamanlama.bekle = async () => {};
  const { db, schema } = await import('../server/db/client');
  const { isNull } = await import('drizzle-orm');
  if (!db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()) await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
  const closed = await h.ok<{ day: { id: string; date: string } }>('mudur', 'POST', '/cash/day/close', { countedCash: null });
  dayId = closed.day.id;
  dayDate = closed.day.date;
}, 60_000);
afterAll(async () => {
  h.cleanup();
  await new Promise((r) => server.close(r));
});
beforeEach(() => {
  fotoQueue = [];
  fotoDefault = okFoto;
});

describe('kasa sunucusu → panel (imzalı iletim)', () => {
  it('durum: imzalı GET, gün ve şube sorguda; kart istenir ve etiketi alır', async () => {
    const before = calls.length;
    const r = await status();
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ durum: 'acik', istenir: true, var: 0, etiket: 'Pavo gün sonu fişi', beko: false, kalan: 6 });
    const get = calls.slice(before).find((c) => c.url.pathname === PATH)!;
    expect(get.method).toBe('GET');
    expect(get.url.searchParams.get('date')).toBe(dayDate);
    expect(get.url.searchParams.get('sube')).toBe('marina');
    expect(signedOk(get)).toBe(true);
  });

  it('durum 60 sn saklanır: ikinci soru panele gitmez', async () => {
    await status();
    const n = fotoCalls().length;
    const again = await h.call<FotoDurumu>('kasa', 'GET', `/sync/lafmaliyet/gun/${dayId}/fotograf`);
    expect(again.status).toBe(200);
    expect(fotoCalls().length).toBe(n);
  });

  it('gönderim: pos/gun ile aynı imza, sözleşmenin gövdesi; anahtar tarayıcıya dönmez', async () => {
    const before = calls.length;
    const gorsel = jpeg(1);
    const r = await send('kasa', gorsel);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, var: 1, durum: 'bagli', yeni: true });
    expect(JSON.stringify(r.json)).not.toContain(SECRET);
    const post = calls.slice(before).find((c) => c.url.pathname === PATH && c.method === 'POST')!;
    expect(signedOk(post)).toBe(true);
    expect(post.headers['content-type']).toContain('application/json');
    const b = post.body!;
    expect(Object.keys(b).sort()).toEqual(['date', 'gonderen', 'gorsel', 'requestId', 'sube', 'tur', 'version']);
    expect(b).toMatchObject({ version: 1, date: dayDate, tur: 'kasa-okc', sube: 'marina', gorsel });
    expect(String(b.requestId)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(typeof b.gonderen === 'string' && b.gonderen.length > 0 && b.gonderen.length <= 80).toBe(true);
  });

  it('aynı fotoğrafın yeniden denemesi aynı requestId; başka fotoğraf başka requestId', async () => {
    const before = fotoCalls().length;
    fotoQueue = [(_c, res) => json(res, 500, { error: 'server_error' })];
    const first = await send('kasa', jpeg(2));
    expect(first.json).toMatchObject({ ok: false, kod: 'gecici', yeniden: true });
    const again = await send('kasa', jpeg(2));
    expect(again.json).toMatchObject({ ok: true });
    await send('kasa', jpeg(3));
    const ids = fotoCalls()
      .slice(before)
      .filter((c) => c.method === 'POST')
      .map((c) => c.body!.requestId);
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('409 mesgul: Retry-After kadar beklenip aynı requestId ile yeniden denenir', async () => {
    const before = fotoCalls().length;
    const busy = (_c: PanelCall, res: ServerResponse) => json(res, 409, { error: 'mesgul', message: 'kaydediliyor' }, { 'retry-after': '5' });
    fotoQueue = [busy, busy];
    const r = await send('kasa', jpeg(4));
    expect(r.json).toMatchObject({ ok: true });
    const posts = fotoCalls().slice(before);
    expect(posts).toHaveLength(3);
    expect(new Set(posts.map((c) => c.body!.requestId)).size).toBe(1);
    // Hep meşgulse kasiyere "birkaç saniye sonra" denir, aynı fotoğraf yeniden denenebilir
    fotoQueue = [busy, busy, busy];
    expect((await send('kasa', jpeg(5))).json).toEqual({ ok: false, kod: 'mesgul', mesaj: FOTO_METIN.mesgul, yeniden: true });
  });

  it('eski panel (404, JSON yok): durum ve gönderim hata değil, sade not', async () => {
    fotoDefault = (_c, res) => {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<html>404</html>');
    };
    expect((await send('kasa', jpeg(6))).json).toEqual({ ok: false, kod: 'eski_panel', mesaj: FOTO_METIN.eskiPanel, yeniden: false });
    expect(mod.durumYaniti(404, null, dayDate, true)).toMatchObject({ durum: 'eski_panel', mesaj: FOTO_METIN.eskiPanel });
  });

  it('internet yok: durum ve gönderim "İnternet yok" der, hata çıkarmaz', async () => {
    fotoDefault = (_c, res) => res.socket?.destroy();
    const r = await send('kasa', jpeg(7));
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: false, kod: 'internet_yok', mesaj: FOTO_METIN.internetYok, yeniden: true });
    expect(mod.fotoAgHatasi(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))).toMatchObject({ kod: 'internet_yok' });
    expect(mod.fotoAgHatasi(Object.assign(new Error('zaman'), { name: 'TimeoutError' }))).toMatchObject({ kod: 'gecici', yeniden: true });
  });

  it('kasanın denetimi: yetki gün sonu alanınki, gün kapalı olmalı, görsel JPEG/PNG/WebP ve 2 MB', async () => {
    expect((await send('garson', jpeg(8))).status).toBe(403);
    expect((await status('garson')).status).toBe(403);
    expect((await send('kasa', Buffer.from('%PDF-1.4 merhaba dunya').toString('base64'))).status).toBe(422);
    expect((await send('kasa', 'bu base64 değil!')).status).toBe(422);
    const big = Buffer.alloc(2 * 1024 * 1024 + 10, 1);
    big.set([0xff, 0xd8, 0xff], 0);
    expect((await send('kasa', big.toString('base64'))).status).toBe(422);
    // Gövde sınırı yalnız bu yolda 3 MB: fazlası okunmadan 413
    const huge = await h.call('kasa', 'POST', `/sync/lafmaliyet/gun/${dayId}/fotograf`, { gorsel: 'A'.repeat(3 * 1024 * 1024 + 100) });
    expect(huge.status).toBe(413);
    // Açık gün: kapanan gün geçmişe alınır (bir tarihe tek Z), bugüne yeni gün açılır
    const { db, schema } = await import('../server/db/client');
    const { eq, isNull } = await import('drizzle-orm');
    db.update(schema.businessDays).set({ date: '2026-09-01' }).where(eq(schema.businessDays.id, dayId)).run();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    const open = db.select().from(schema.businessDays).where(isNull(schema.businessDays.closedAt)).get()!;
    const r = await send('kasa', jpeg(9), open.id);
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('day_open');
    expect((await send('kasa', jpeg(9), 'yok')).status).toBe(404);
  });
});

describe('panelin hata kodları Türkçe metne', () => {
  const map = (status: number, body: unknown) => mod.fotoYaniti(status, body, '2026-12-01');
  it.each([
    [409, { error: 'mesgul' }, 'mesgul', FOTO_METIN.mesgul, true],
    [409, { error: 'gun_yok' }, 'gun_yok', FOTO_METIN.gunYok, true],
    [409, { error: 'gun_disi' }, 'gun_disi', FOTO_METIN.gunDisi, false],
    [409, { error: 'rapor_elle' }, 'rapor_elle', FOTO_METIN.raporElle, false],
    [409, { error: 'rejected', message: 'Rapor kilitli' }, 'reddedildi', 'Rapor kilitli', false],
    [429, { error: 'bolum_dolu' }, 'sinir', FOTO_METIN.bolumDolu, false],
    [429, { error: 'gunluk_sinir' }, 'sinir', FOTO_METIN.gunlukSinir, false],
    [429, { error: 'rate_limited' }, 'hiz', FOTO_METIN.hiz, true],
    [413, { error: 'too_large' }, 'buyuk', FOTO_METIN.buyuk, false],
    [400, { error: 'invalid', field: 'gorsel' }, 'buyuk', FOTO_METIN.buyuk, false],
    [503, { error: 'no_storage' }, 'depo', FOTO_METIN.depo, false],
    [503, { error: 'not_configured' }, 'depo', FOTO_METIN.depo, false],
    [500, { error: 'server_error' }, 'gecici', FOTO_METIN.gecici, true],
    [404, null, 'eski_panel', FOTO_METIN.eskiPanel, false],
  ] as const)('%i %j → %s', (code, body, kod, mesaj, yeniden) => {
    expect(map(code, body)).toEqual({ ok: false, kod, mesaj, yeniden });
  });

  it('sınır metinleri "Bu gün için fotoğraf sınırı doldu" ile başlar; 413/400 "çok büyük ya da okunamadı"', () => {
    expect(FOTO_METIN.bolumDolu.startsWith(FOTO_METIN.sinir)).toBe(true);
    expect(FOTO_METIN.gunlukSinir.startsWith(FOTO_METIN.sinir)).toBe(true);
    expect(FOTO_METIN.buyuk).toContain('Fotoğraf çok büyük ya da okunamadı');
  });

  it('200 yalnız ok ve aynı günle başarı; 401 anahtar, 403 şube metni', () => {
    expect(map(200, { ok: true, date: '2026-12-01', var: 2, durum: 'bekliyor', yeni: false })).toEqual({ ok: true, var: 2, durum: 'bekliyor', yeni: false });
    expect(map(200, { ok: true, date: '2026-11-30' })).toMatchObject({ ok: false, kod: 'gecici' });
    expect(map(200, '<html>giriş</html>')).toMatchObject({ ok: false, kod: 'gecici' });
    expect(map(401, { error: 'unauthorized' })).toMatchObject({ ok: false, kod: 'anahtar', yeniden: false });
    const wrong = map(403, { error: 'wrong_branch', sube: 'marina', expected: 'tuzla' });
    expect(wrong).toMatchObject({ ok: false, kod: 'sube' });
    expect(!wrong.ok && wrong.mesaj).toContain('"tuzla"');
  });

  it('durum yanıtı: gün panele ulaşmadıysa "gidiyor", ulaştıysa "saymıyor"; bozuk gövde hata sayılır, kart açık kalır', () => {
    expect(mod.durumYaniti(200, durumOf('2026-12-01', { durum: 'gun_yok', etiket: null }), '2026-12-01', false)).toMatchObject({ durum: 'gun_yok', mesaj: FOTO_METIN.gunGidiyor });
    expect(mod.durumYaniti(200, durumOf('2026-12-01', { durum: 'gun_yok', etiket: null }), '2026-12-01', true)).toMatchObject({ durum: 'gun_yok', mesaj: FOTO_METIN.gunSayilmiyor });
    expect(mod.durumYaniti(200, { bozuk: true }, '2026-12-01', true)).toMatchObject({ durum: 'hata' });
    expect(mod.durumYaniti(503, { error: 'no_storage' }, '2026-12-01', true)).toMatchObject({ durum: 'kapali' });
  });

  it('istek kimliği: aynı şube, gün ve baytlar aynı; panelin biçimine uyar', () => {
    const a = mod.fotoIstekKimligi('marina', '2026-12-01', new Uint8Array([1, 2, 3]));
    expect(a).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(mod.fotoIstekKimligi('marina', '2026-12-01', new Uint8Array([1, 2, 3]))).toBe(a);
    expect(mod.fotoIstekKimligi('tuzla', '2026-12-01', new Uint8Array([1, 2, 3]))).not.toBe(a);
    expect(mod.fotoIstekKimligi('marina', '2026-12-02', new Uint8Array([1, 2, 3]))).not.toBe(a);
    expect(mod.gonderenAdi(`  Ayşe\n${'x'.repeat(100)}`)).toHaveLength(80);
    expect(mod.gonderenAdi('   ')).toBeNull();
  });
});

describe('kart (Marina Pavo, Tuzla Beko; sahibin ipucu)', () => {
  const root = join(__dirname, '..');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));
  async function render(device: 'pavo' | 'token' | null, d: Partial<FotoDurumu>) {
    const { DayClosePhoto, GUN_FOTO_KEY } = (await load('src/pages/cash/DayClosePhoto.tsx')) as { DayClosePhoto: FC<Record<string, unknown>>; GUN_FOTO_KEY: string };
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const qc = new QueryClient();
    const full: FotoDurumu = { durum: 'acik', istenir: true, var: 0, etiket: null, beko: null, kalan: 6, gonderildi: true, mesaj: null, ...d };
    qc.setQueryData([GUN_FOTO_KEY, 'g1'], full);
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(DayClosePhoto, { dayId: 'g1', device })));
  }
  const text = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

  it('metinler: Pavo ve Beko ayrı, ikisinde de WhatsApp Web ve Asil yönetim paneli ipucu', () => {
    expect(FOTO_IPUCU).toContain("WhatsApp Web'den masaüstüne indirip");
    expect(FOTO_IPUCU).toContain('telefonunuzdan Asil yönetim panelinden');
    expect(FOTO_FISI.pavo.metin).toBe(`Pavo gün sonu fişinin fotoğrafını ekleyin. ${FOTO_IPUCU}`);
    expect(FOTO_FISI.beko.baslik).toBe('Beko Z raporunun fotoğrafı');
    expect(FOTO_FISI.beko.metin).toContain(FOTO_IPUCU);
    expect(fotoFisi('pavo', { beko: true })).toBe('pavo');
    expect(fotoFisi('token', null)).toBe('beko');
    expect(fotoFisi(null, { beko: true })).toBe('beko');
    expect(fotoFisi(null, { beko: false, etiket: 'Pavo gün sonu fişi' })).toBe('pavo');
    expect(fotoFisi(null, null)).toBe('genel');
  });

  it('Marina (Pavo): Pavo başlığı, ipucu, dosya seç (JPG/PNG/WebP), Şimdi değil', async () => {
    const html = text(await render('pavo', {}));
    expect(html).toContain(FOTO_FISI.pavo.baslik);
    expect(html).toContain(FOTO_IPUCU);
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/jpeg,image/png,image/webp"');
    expect(html).toContain('Fotoğraf seç');
    expect(html).toContain('Şimdi değil');
    expect(html).not.toContain('Beko');
    expect(html).not.toMatch(/lafmaliyet|ladmin/i);
  });

  it('Tuzla (Beko): Beko Z raporu metni', async () => {
    const html = text(await render('token', { etiket: 'Beko yazarkasa Z raporu', beko: true }));
    expect(html).toContain(FOTO_FISI.beko.baslik);
    expect(html).toContain('Z no fotoğraftan okunur');
    expect(html).not.toContain('Pavo');
  });

  it('eklendi sayısı, eski panel notu (düğmesiz), internet yok notu, kapalıda kart yok', async () => {
    expect(await render('pavo', { var: 1, istenir: false })).toContain('Eklendi (1)');
    const eski = text(await render('pavo', { durum: 'eski_panel', mesaj: FOTO_METIN.eskiPanel }));
    expect(eski).toContain(FOTO_METIN.eskiPanel);
    expect(eski).not.toContain('Fotoğraf seç');
    expect(eski).toContain('Şimdi değil');
    const yok = text(await render('pavo', { durum: 'internet_yok', mesaj: FOTO_METIN.internetYok }));
    expect(yok).toContain(FOTO_METIN.internetYok);
    expect(await render('pavo', { durum: 'kapali' })).toBe('');
  });

  it('küçültme kuralı panelinkiyle aynı: uzun kenar 2576, ~3,7 MP, küçük görsel büyütülmez', () => {
    expect(fitWithin(4000, 3000, 2576, 3_700_000).width).toBeLessThanOrEqual(2576);
    const f = fitWithin(4000, 3000, 2576, 3_700_000);
    expect(f.width * f.height).toBeLessThanOrEqual(3_710_000);
    expect(fitWithin(1600, 1200, 2576, 3_700_000)).toEqual({ width: 1600, height: 1200 });
  });
});
