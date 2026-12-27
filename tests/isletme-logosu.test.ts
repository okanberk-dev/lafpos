import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DisplayConfigDTO, DisplayStateDTO, PickupBoardDTO } from '@shared/types';
import { en } from '../shared/dil/en';
import { tr } from '../shared/dil/tr';
import { sunucuMetni, uyariCevirisi } from '../shared/sunucu-metni';
import { type Harness, startApp } from './harness';

/**
 * İşletmenin yüklediği logo (sahibin isteği, 29 Kasım 2026; shared/isletme-logosu.ts): Yönetim › Müşteri ekranı'ndan
 * yüklenir, değişir, kaldırılır. Tür ve boyut sunucuda denetlenir; kimlik yalnız logo varken gider (logosuz kasanın
 * yanıtları ve ekranları aynı kalır); baytlar ekran görsellerinin herkese açık ucundan kimliğiyle okunur. Ekranda her
 * kasada tek kural: yüklenen logo, yoksa bugünkü çizim. Ölçüler tarayıcıda denetlenir (e2e/sitesiz.mjs)
 */
const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(__dirname, '..', p));

let siteUrl = '';
let bootLogo: string | undefined;
let depoLogo: unknown = null;
vi.mock('../src/lib/boot', async (asil) => ({ ...(await asil<object>()), useBoot: () => ({ integrations: { laffogatoUrl: siteUrl }, settings: {}, ...(bootLogo ? { isletmeLogosu: bootLogo } : {}) }) }));
// Tarayıcı işi (fetch, nesne adresi, tuval) burada çalışmaz: çizim, kancanın verdiği sonuçla denenir
vi.mock('../src/lib/isletmeLogosu', async (asil) => ({ ...(await asil<object>()), useIsletmeLogosu: (id: string | undefined) => (id ? depoLogo : null) }));

/** Başı doğru sihirli baytlar: sunucu türü içerikten okur, çözmez */
const png = (n: number, boy = 60) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(boy, n)]).toString('base64');
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 9)]).toString('base64');
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(60, 3)]).toString('base64');
const KIMLIK = /^[a-f0-9]{16}$/;

describe('logo: kayıt ve uçlar', () => {
  let h: Harness;
  let ilkCevap = '';
  const UC = '/admin/business-logo';
  const config = () => h.ok<DisplayConfigDTO & { isletmeLogosu?: string }>('', 'GET', '/public/display-config');
  const yaz = (gorsel: string | null, kim = 'patron') => h.call<{ isletmeLogosu?: string | null; error?: string; code?: string }>(kim, 'PUT', UC, { gorsel });
  const denetim = async () => (await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=50')).filter((a) => a.action === 'settings.business_logo');
  beforeAll(async () => {
    h = await startApp({}, { branch: 'ornek' });
    ilkCevap = JSON.stringify(await config());
  });
  afterAll(() => h.cleanup());

  it('logosuz kasada alan hiçbir yanıtta yok', async () => {
    expect(await config()).not.toHaveProperty('isletmeLogosu');
    expect(await h.ok('', 'GET', '/public/board')).not.toHaveProperty('isletmeLogosu');
    expect(await h.ok('kasa', 'GET', '/bootstrap')).not.toHaveProperty('isletmeLogosu');
    expect((await yaz(null)).json).toEqual({ isletmeLogosu: null });
    expect(await denetim(), 'olmayan logoyu kaldırmak kayıt düşmez').toHaveLength(0);
  });

  it('patron yükler: ekran ayarı, çağrı ekranı ve açılış verisi yalnız kimliği taşır; baytlar kimliğiyle, oturumsuz ve kalıcı önbellekle okunur', async () => {
    const r = await yaz(png(1));
    expect(r.status).toBe(200);
    const id = r.json.isletmeLogosu!;
    expect(id).toMatch(KIMLIK);
    const yanitlar = [await config(), await h.ok<PickupBoardDTO>('', 'GET', '/public/board'), await h.ok('kasa', 'GET', '/bootstrap')];
    for (const y of yanitlar) {
      expect(y).toHaveProperty('isletmeLogosu', id);
      expect(JSON.stringify(y)).not.toContain(png(1).slice(12, 40));
    }
    const g = await h.call('', 'GET', `/public/display-image/${id}`);
    expect(g.status).toBe(200);
    expect(g.headers.get('content-type')).toBe('image/png');
    expect(g.headers.get('x-content-type-options')).toBe('nosniff');
    expect(g.headers.get('cache-control')).toContain('immutable');
  });

  it('değişince kimlik değişir, eskisi 404 olur; aynı dosya yeniden yüklenince bir şey yazılmaz', async () => {
    const eski = (await config()).isletmeLogosu!;
    const olay = vi.fn();
    const { bus } = await import('../server/lib/events');
    bus.on('event', olay);
    const once = (await denetim()).length;
    expect((await yaz(png(1))).json.isletmeLogosu).toBe(eski);
    expect(olay).not.toHaveBeenCalled();
    expect(await denetim()).toHaveLength(once);
    const yeni = (await yaz(webp)).json.isletmeLogosu!;
    bus.off('event', olay);
    expect(yeni).not.toBe(eski);
    expect(olay).toHaveBeenCalledTimes(1);
    expect(olay.mock.calls[0]![0]).toMatchObject({ topic: 'settings', kind: 'business_logo' });
    expect((await config()).isletmeLogosu).toBe(yeni);
    expect((await h.call('', 'GET', `/public/display-image/${eski}`)).status).toBe(404);
    expect((await h.call('', 'GET', `/public/display-image/${yeni}`)).headers.get('content-type')).toBe('image/webp');
    expect((await denetim()).length).toBe(once + 1);
  });

  it('yalnız ayar yetkisi yazar; SVG, HTML, bozuk ve büyük dosya açık bir metinle reddedilir, kayıtlı logo durur', async () => {
    const { ISLETME_LOGOSU_MAX_BAYT, ISLETME_LOGOSU_METIN } = await load('shared/isletme-logosu.ts');
    const eski = (await config()).isletmeLogosu;
    for (const kim of ['kasa', 'garson', 'mudur']) {
      const izin = (await h.ok<{ me: { permissions: string[] } }>(kim, 'GET', '/bootstrap')).me.permissions.includes('ayar.yonet');
      if (!izin) expect((await yaz(png(5), kim)).status, kim).toBe(403);
    }
    expect((await yaz(png(5), '')).status).toBe(401);
    const b64 = (s: string) => Buffer.from(s).toString('base64');
    for (const metin of ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', '<?xml version="1.0"?><svg/>', '<!doctype html><script>1</script>', 'GIF89a................'])
      expect((await yaz(b64(metin))).json, metin).toMatchObject({ error: ISLETME_LOGOSU_METIN.tur, code: 'business_logo_type' });
    expect(ISLETME_LOGOSU_METIN.tur).toMatch(/SVG/);
    expect((await yaz('bu base64 değil!')).json).toMatchObject({ error: ISLETME_LOGOSU_METIN.bozuk, code: 'business_logo_invalid' });
    const buyuk = Buffer.concat([Buffer.from(png(1), 'base64'), Buffer.alloc(ISLETME_LOGOSU_MAX_BAYT)]).toString('base64');
    expect((await yaz(buyuk)).json).toMatchObject({ error: ISLETME_LOGOSU_METIN.buyuk, code: 'business_logo_large' });
    expect((await h.call('patron', 'PUT', UC, {})).status, 'boş gövde logoyu silmez').toBe(422);
    expect((await h.call('patron', 'PUT', UC, { gorsel: '' })).status).toBe(422);
    expect((await config()).isletmeLogosu).toBe(eski);
  });

  it('adres yalnız kayıtlı kimliği açar: başka kayıt, yol ve biçim 404, önbelleğe girmez', async () => {
    const id = (await config()).isletmeLogosu!;
    for (const yol of ['isletme.logo', 'isletme.logo.veri', '..%2F..%2Fetc', `${id}%00`, id.toUpperCase(), `${id}.png`, '0123456789abcdef', '__proto__']) {
      const r = await h.call('', 'GET', `/public/display-image/${yol}`);
      expect(r.status, yol).toBe(404);
      expect(r.headers.get('cache-control'), yol).toBe('no-store');
    }
  });

  it('ekran görselleriyle birbirine karışmaz: aynı dosya iki yerde de olsa biri kaldırılınca öbürü kalır', async () => {
    const id = (await yaz(jpeg)).json.isletmeLogosu!;
    expect((await h.ok<{ images: string[] }>('patron', 'PUT', '/admin/display-images', { gorseller: [jpeg] })).images).toEqual([id]);
    await h.ok('patron', 'PUT', '/admin/display-images', { gorseller: [] });
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status, 'görsel kalkınca logo durur').toBe(200);
    await h.ok('patron', 'PUT', '/admin/display-images', { gorseller: [jpeg] });
    await yaz(null);
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status, 'logo kalkınca görsel durur').toBe(200);
    expect((await config()).images).toEqual([id]);
    await h.ok('patron', 'PUT', '/admin/display-images', { gorseller: [] });
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status).toBe(404);
  });

  it('yedek logoyu taşır: veritabanının kopyasında kimlik ve baytlar var, geri yüklenince ekran onu bulur', async () => {
    const id = (await yaz(png(4))).json.isletmeLogosu!;
    const { db, schema } = await import('../server/db/client');
    const kayitlar = db.select().from(schema.syncState).all().filter((r) => r.key.startsWith('isletme.logo')) as { key: string; value: { id: string; veri?: string } }[];
    expect(kayitlar.map((k) => k.key).sort()).toEqual(['isletme.logo', 'isletme.logo.veri']);
    // Yarım dakikada ve 3 sn'de bir okunan kayıt küçük: baytlar ayrı satırda
    expect(JSON.stringify(kayitlar.find((k) => k.key === 'isletme.logo')!.value).length).toBeLessThan(120);
    expect(kayitlar.find((k) => k.key === 'isletme.logo.veri')!.value).toMatchObject({ id, veri: png(4) });
    // Yalnız kimliğin satırı gelmiş kopya: ekran kimliği alır, görsel 404 (ekran bugünkü çizime döner), kasa çalışır
    await yaz(null);
    db.insert(schema.syncState).values({ key: 'isletme.logo', value: { id }, updatedAt: 1 }).run();
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status).toBe(404);
    db.insert(schema.syncState).values({ key: 'isletme.logo.veri', value: { id, tur: 'image/png', veri: png(4) }, updatedAt: 1 }).run();
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status).toBe(200);
  });

  it('görseli kaybolmuş ya da bozulmuş logo aynı dosya yeniden yüklenince onarılır ("dosyayı yeniden yükleyin")', async () => {
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const id = (await yaz(png(4))).json.isletmeLogosu!;
    const satir = eq(schema.syncState.key, 'isletme.logo.veri');
    for (const [ad, boz] of [
      ['satır yok', () => db.delete(schema.syncState).where(satir).run()],
      ['base64 bozuk', () => db.update(schema.syncState).set({ value: { id, tur: 'image/png', veri: 'bozuk!' } }).where(satir).run()],
      ['başka baytlar', () => db.update(schema.syncState).set({ value: { id, tur: 'image/png', veri: png(6) } }).where(satir).run()],
    ] as const) {
      boz();
      expect((await yaz(png(4))).json.isletmeLogosu, ad).toBe(id);
      const g = await h.call('', 'GET', `/public/display-image/${id}`);
      expect(g.status, ad).toBe(200);
      expect(db.select().from(schema.syncState).where(satir).get()!.value, ad).toMatchObject({ id, veri: png(4) });
    }
  });

  it("AsilPOS Uzaktan'ın özetine girmez", async () => {
    const { buildSnapshot } = await import('../server/sync/cloud');
    const id = (await config()).isletmeLogosu!;
    expect(id).toMatch(KIMLIK);
    const ozet = buildSnapshot(0);
    expect(JSON.stringify(ozet)).not.toMatch(new RegExp(`isletmeLogosu|${id}`));
  });

  it('kaldırılınca bütün yanıtlar ilk hâline döner; denetim kaydı kimin ne yaptığını söyler', async () => {
    const id = (await config()).isletmeLogosu!;
    expect((await yaz(null)).json).toEqual({ isletmeLogosu: null });
    expect(JSON.stringify(await config())).toBe(ilkCevap);
    expect(await h.ok('', 'GET', '/public/board')).not.toHaveProperty('isletmeLogosu');
    expect(await h.ok('kasa', 'GET', '/bootstrap')).not.toHaveProperty('isletmeLogosu');
    expect((await h.call('', 'GET', `/public/display-image/${id}`)).status).toBe(404);
    const { db, schema } = await import('../server/db/client');
    expect(db.select().from(schema.syncState).all().filter((r) => r.key.startsWith('isletme.logo'))).toHaveLength(0);
    const iletiler = [...new Set((await denetim()).map((a) => a.message))];
    expect(iletiler).toHaveLength(2);
    for (const m of iletiler) {
      const ing = uyariCevirisi('en', m);
      expect(ing, m).toMatch(/business logo/);
      expect(ing).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }
  });

  it('yazma tek işlemdir: denetim kaydı düşerse logo da yazılmaz', async () => {
    const { db, schema } = await import('../server/db/client');
    const { sql } = await import('drizzle-orm');
    db.run(sql`CREATE TRIGGER logo_dene BEFORE INSERT ON audit_log WHEN NEW.action = 'settings.business_logo' BEGIN SELECT RAISE(ABORT, 'deneme'); END`);
    try {
      expect((await yaz(png(8))).status).toBe(500);
      expect(await config()).not.toHaveProperty('isletmeLogosu');
      expect(db.select().from(schema.syncState).all().filter((r) => r.key.startsWith('isletme.logo'))).toHaveLength(0);
    } finally {
      db.run(sql`DROP TRIGGER logo_dene`);
    }
  });
});

describe('logo: okunurluk ve yer (saf hesap)', () => {
  /** Saydam zeminde tek tonlu ya da iki tonlu yazı: [renk, pay] */
  const pikseller = (mur: [number, number, number, number][], toplam = 1000) => {
    const d = new Uint8ClampedArray(toplam * 4);
    let i = 0;
    for (const [r, g, b, pay] of mur) for (let k = 0; k < pay * toplam; k++, i++) d.set([r, g, b, 255], i * 4);
    return d;
  };
  const taban = async (mur: [number, number, number, number][], tema: string) => {
    const { pikselOzeti, logoTabani, LOGO_ZEMINLERI } = await load('shared/isletme-logosu.ts');
    return logoTabani(pikselOzeti(pikseller(mur), 1000), LOGO_ZEMINLERI[tema]);
  };
  type Renk = [number, number, number];
  /** Amblem (dolu kare) ve saydam boşlukla ayrılmış, tek satırlık ad (dik çubuklar: harflerin gövdesi); `yer`: ad altta ya da yanda */
  const amblemliLogo = (amblem: Renk, ad: Renk, yer: 'altta' | 'yanda', punto = 12) => {
    const [en, boy, kenar] = yer === 'altta' ? [120, 124 + punto, 120] : [260, 100, 100];
    const d = new Uint8ClampedArray(en * boy * 4);
    const boya = (x0: number, y0: number, w: number, h: number, r: Renk) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) d.set([...r, 255], (y * en + x) * 4);
    };
    boya(0, 0, kenar, kenar, amblem);
    for (let i = 0; i < 9; i++) {
      if (yer === 'altta') boya(6 + i * 12, 122, 3, punto, ad);
      else boya(112 + i * 16, 35, 5, 30, ad);
    }
    return { d, en };
  };
  const amblemliTaban = async (tema: string, ...a: Parameters<typeof amblemliLogo>) => {
    const { pikselOzeti, logoTabani, LOGO_ZEMINLERI } = await load('shared/isletme-logosu.ts');
    const { d, en } = amblemliLogo(...a);
    return logoTabani(pikselOzeti(d, en), LOGO_ZEMINLERI[tema]);
  };
  const SIYAH: [number, number, number, number] = [10, 10, 10, 0.3];
  const BEYAZ: [number, number, number, number] = [255, 255, 255, 0.3];
  const TURUNCU: [number, number, number, number] = [255, 90, 31, 0.3];

  it('koyu logo gecede açık, beyaz logo açık temada mürekkep tabana oturur; zaten okunan logoya taban yok', async () => {
    expect(await taban([SIYAH], 'gece')).toBe('acik');
    expect(await taban([SIYAH], 'yesil')).toBe('acik');
    expect(await taban([SIYAH], 'porselen')).toBeNull();
    expect(await taban([BEYAZ], 'porselen')).toBe('koyu');
    expect(await taban([BEYAZ], 'gece')).toBeNull();
    for (const tema of ['gece', 'porselen', 'yesil']) expect(await taban([TURUNCU], tema), tema).toBeNull();
    // Koyu yeşil logo ev yeşilinde kaybolur
    expect(await taban([[12, 70, 50, 0.3]], 'yesil')).toBe('acik');
  });

  it('yarısı koyu yarısı renkli logoda okunmayan yarı da sayılır; iki tabanda da kaybolacaksa taban eklenmez', async () => {
    expect(await taban([[10, 10, 10, 0.15], [255, 90, 31, 0.15]], 'gece')).toBe('acik');
    expect(await taban([[10, 10, 10, 0.15], [255, 255, 255, 0.15]], 'gece')).toBeNull();
  });

  it('renkli amblemin altındaki ya da yanındaki ad pikselce küçük de olsa sayılır: koyu ad gecede açık, beyaz ad açık temada mürekkep tabanda okunur', async () => {
    const [turuncu, kehribar, mavi, siyah, lacivert, beyaz]: Renk[] = [[255, 90, 31], [245, 158, 11], [29, 78, 216], [17, 17, 17], [15, 23, 42], [255, 255, 255]];
    for (const yer of ['altta', 'yanda'] as const) {
      for (const [amblem, ad] of [[turuncu, siyah], [kehribar, siyah], [mavi, lacivert]] as const) {
        expect(await amblemliTaban('gece', amblem, ad, yer), `${amblem} ${yer}`).toBe('acik');
        expect(await amblemliTaban('porselen', amblem, ad, yer), `${amblem} ${yer}`).toBeNull();
      }
      for (const amblem of [turuncu, mavi]) {
        expect(await amblemliTaban('porselen', amblem, beyaz, yer), `${amblem} ${yer}`).toBe('koyu');
        expect(await amblemliTaban('gece', amblem, beyaz, yer), `${amblem} ${yer}`).toBeNull();
      }
      expect(await amblemliTaban('gece', turuncu, turuncu, yer), yer).toBeNull();
    }
    // Küçük ad da okunur, birkaç piksellik leke taban getirmez
    expect(await amblemliTaban('gece', turuncu, siyah, 'altta', 5)).toBe('acik');
    expect(await amblemliTaban('gece', turuncu, siyah, 'altta', 1)).toBeNull();
  });

  it('taban adı yutmaz: okunan adın amblemi soluksa ya da siyahsa logo tabansız kalır', async () => {
    const [sari, siyah, beyaz]: Renk[] = [[245, 217, 10], [17, 17, 17], [255, 255, 255]];
    for (const yer of ['altta', 'yanda'] as const) {
      // Sarı amblem, siyah ad: açık temada mürekkep taban adı yutardı; gecede beyaz taban adı gösterir
      expect(await amblemliTaban('porselen', sari, siyah, yer), yer).toBeNull();
      expect(await amblemliTaban('gece', sari, siyah, yer), yer).toBe('acik');
      expect(await amblemliTaban('gece', siyah, beyaz, yer), yer).toBeNull();
    }
  });

  it('kendi zemini olan görsel (saydamsız fotoğraf, dolu daire) olduğu gibi durur; tek renk dolu biçim kaybolmaz', async () => {
    expect(await taban([[0, 0, 0, 1]], 'gece')).toBeNull();
    expect(await taban([[10, 10, 10, 0.5], [240, 240, 240, 0.28]], 'gece')).toBeNull();
    expect(await taban([[10, 10, 10, 0.78]], 'gece')).toBe('acik');
  });

  it('saydam kenar kırpılır: dolu alanın sınırı bulunur, bomboş görselde alan yok', async () => {
    const { doluAlan } = await load('shared/isletme-logosu.ts');
    const en = 20;
    const d = new Uint8ClampedArray(en * 10 * 4);
    for (const [x, y] of [[4, 2], [15, 7]]) d[(y! * en + x!) * 4 + 3] = 255;
    expect(doluAlan(d, en, 10)).toEqual({ x: 4, y: 2, en: 12, boy: 6 });
    expect(doluAlan(new Uint8ClampedArray(en * 10 * 4), en, 10)).toBeNull();
  });

  it('başlık satırına yalnız orada okunacak logo girer: çok dik ve çok uzun logoda işletmenin adı kalır', async () => {
    const { satiraSigar } = await load('shared/isletme-logosu.ts');
    expect([0.2, 0.49, 0.5, 1, 4, 12, 12.1, 20].map((o) => satiraSigar(o))).toEqual([false, false, true, true, true, true, false, false]);
  });
});

describe('logo: ekranlar', () => {
  const DURUMLAR: Record<string, DisplayStateDTO> = {
    karsilama: { kind: 'idle', at: 0 },
    siparis: { kind: 'order', at: 1, label: 'Satış #1', lines: [{ name: 'Yastık', size: null, qty: 1, options: '', total: 100 }], discount: 0, service: 0, total: 100, paid: 0, due: 100 },
    tesekkur: { kind: 'thanks', at: 1, total: 100, call: 'No 34' },
  };
  const LOGO = { id: 'a'.repeat(16), url: 'blob:ornek/logo', en: 600, boy: 200, dolu: 0.3, tonlar: Array.from({ length: 24 }, (_, i) => (i === 0 ? 1 : 0)), parcalar: [[0.02, 0.02, 1]] };
  const LAF = 'viewBox="0 0 1035.2 846"';
  async function ciz(state: DisplayStateDTO, over: Record<string, unknown> = {}, ayar: Record<string, unknown> = {}) {
    const { CustomerDisplayView, DISPLAY_DEFAULTS } = await load('src/components/display/CustomerDisplayView.tsx');
    return renderToStaticMarkup(createElement(CustomerDisplayView as FC<Record<string, unknown>>, { state, config: { ...DISPLAY_DEFAULTS, ...ayar }, businessName: 'Ornek Magaza', now: 0, logo: false, images: [], ...over }));
  }
  const imgSay = (html: string) => (html.match(/<img src="blob:ornek\/logo"/g) ?? []).length;
  const nokta = (html: string) => (html.match(/<circle/g) ?? []).length;
  afterEach(() => {
    siteUrl = '';
    bootLogo = undefined;
    depoLogo = null;
    vi.unstubAllGlobals();
  });

  it('sitesiz karşılama: ortadaki A\'nın yerine logo; ışık, noktalar, mağazanın adı ve köşe imzası kalır', async () => {
    const [once, sonra] = [await ciz(DURUMLAR.karsilama!), await ciz(DURUMLAR.karsilama!, { yuklenenLogo: LOGO })];
    expect(imgSay(once)).toBe(0);
    expect(imgSay(sonra)).toBe(1);
    // Kalan tek işaret köşe imzasınınki
    expect(nokta(once)).toBe(2 * nokta(sonra));
    for (const s of ['class="d-isik"', 'class="d-havuz"', 'data-asilpos-imza', '<h1 data-isletme-adi=""']) expect(sonra).toContain(s);
    // "İşaret kapalı" yalnız AsilPOS'un A'sı içindir, yüklenen logoyu gizlemez
    expect(imgSay(await ciz(DURUMLAR.karsilama!, { yuklenenLogo: LOGO }, { welcomeMark: false }))).toBe(1);
    // Ekran görseli varken karşılama yerine o
    expect(imgSay(await ciz(DURUMLAR.karsilama!, { yuklenenLogo: LOGO, images: ['/x'] }))).toBe(0);
  });

  it("sipariş ve teşekkürde adın (kafede L'Af'ın) yerinde logo, erişilebilir adı işletmenin adı; ikisi yan yana çizilmez", async () => {
    for (const logo of [false, true])
      for (const ad of ['siparis', 'tesekkur']) {
        const html = await ciz(DURUMLAR[ad]!, { logo, yuklenenLogo: LOGO });
        expect(imgSay(html), `${ad} ${logo}`).toBe(1);
        expect(html).toMatch(/<img src="blob:ornek\/logo" alt="Ornek Magaza"/);
        expect(html).not.toContain(LAF);
        expect(html).not.toContain('data-isletme-adi');
      }
  });

  it("siteye bağlı kafede de aynı kural: L'Af'ın iki yerinde yüklenen logo, kaldırılınca L'Af", async () => {
    const kafe = await ciz(DURUMLAR.karsilama!, { logo: true });
    expect(kafe.split(LAF)).toHaveLength(3);
    const logolu = await ciz(DURUMLAR.karsilama!, { logo: true, yuklenenLogo: LOGO });
    expect(logolu).not.toContain(LAF);
    expect(imgSay(logolu)).toBe(2);
    expect(await ciz(DURUMLAR.karsilama!, { logo: true, yuklenenLogo: null })).toBe(kafe);
  });

  it('başlık satırına sığmayan logoda (çok dik) satırda işletmenin adı, karşılamada yine logo', async () => {
    const dik = { ...LOGO, en: 100, boy: 400 };
    for (const logo of [false, true]) {
      const html = await ciz(DURUMLAR.siparis!, { logo, yuklenenLogo: dik });
      expect(imgSay(html)).toBe(0);
      expect(html).toContain('data-isletme-adi');
      expect(html).not.toContain(LAF);
      expect(imgSay(await ciz(DURUMLAR.karsilama!, { logo, yuklenenLogo: dik }))).toBe(1);
    }
  });

  it('kareye yakın logoda işletmenin adı siparişte ve teşekkürde logonun yanında kalır: logonun içindeki ad o boyda okunmaz', async () => {
    const { satirdaAdla } = await load('shared/isletme-logosu.ts');
    expect([0.5, 1, 1.5, 1.99, 2, 3, 12].map((o) => satirdaAdla(o))).toEqual([true, true, true, true, false, false, false]);
    const kare = { ...LOGO, en: 400, boy: 400 };
    for (const logo of [false, true]) {
      for (const ad of ['siparis', 'tesekkur']) {
        const html = await ciz(DURUMLAR[ad]!, { logo, yuklenenLogo: kare });
        expect(imgSay(html), `${ad} ${logo}`).toBe(1);
        // Ad bir kez okunur: yanındaki logo süs
        expect(html).toMatch(/<img src="blob:ornek\/logo" alt=""/);
        expect(html).toMatch(/<\/span><span data-isletme-adi="true"[^>]*>Ornek Magaza<\/span>/);
        expect(html).not.toContain(LAF);
        // Adı bilinmeyen kasada yalnız logo
        const adsiz = await ciz(DURUMLAR[ad]!, { logo, yuklenenLogo: kare, businessName: ' ' });
        expect(imgSay(adsiz)).toBe(1);
        expect(adsiz).not.toContain('data-isletme-adi');
      }
    }
    // Karşılamanın ortasında logo tek başına
    expect((await ciz(DURUMLAR.karsilama!, { logo: true, yuklenenLogo: kare })).match(/data-isletme-adi/g)).toHaveLength(1);
  });

  it('logo inerken eski çizim bir an belirmez; inmeyen ya da açılmayan logoda bugünkü çizim', async () => {
    const bekleyen = await ciz(DURUMLAR.karsilama!, { yuklenenLogo: 'bekliyor' });
    expect(imgSay(bekleyen)).toBe(0);
    expect(nokta(bekleyen)).toBe(nokta(await ciz(DURUMLAR.karsilama!, {}, { welcomeMark: false })));
    expect(await ciz(DURUMLAR.karsilama!, { logo: true, yuklenenLogo: 'bekliyor' })).not.toContain(LAF);
    for (const s of Object.values(DURUMLAR)) for (const logo of [false, true]) expect(await ciz(s, { logo, yuklenenLogo: null })).toBe(await ciz(s, { logo }));
  });

  it('taban temanın zeminine göre: koyu logo gecede açık tabanda, açık temada tabansız', async () => {
    const tabanlar = async (theme: string) => [...(await ciz(DURUMLAR.karsilama!, { yuklenenLogo: LOGO }, { theme })).matchAll(/data-taban="(\w+)"/g)].map((m) => m[1]);
    expect(new Set(await tabanlar('gece'))).toEqual(new Set(['acik']));
    expect(await tabanlar('porselen')).toEqual([]);
  });

  it('müşteri ekranı ve çağrı ekranı kimliği kendi yanıtından alır; çağrı ekranında ad yanında durur', async () => {
    const bas = (kimlik: string | null) => vi.stubGlobal('document', { getElementById: () => null, querySelector: () => null, documentElement: { dataset: kimlik ? { kimlik } : {}, lang: 'tr' } });
    const sayfa = async (ad: string, anahtar: string[], veri: object): Promise<string> => {
      const qc = new QueryClient();
      qc.setQueryData(anahtar, veri);
      const { default: Sayfa } = await load(`src/pages/${ad}.tsx`);
      return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(Sayfa)) as ReactElement));
    };
    const { DISPLAY_DEFAULTS } = await load('src/components/display/CustomerDisplayView.tsx');
    depoLogo = LOGO;
    for (const kimlik of [null, 'asilpos']) {
      bas(kimlik);
      const board = { preparing: [], ready: [] };
      const [sade, logolu] = [await sayfa('PickupBoardPage', ['pickup-board'], board), await sayfa('PickupBoardPage', ['pickup-board'], { ...board, isletmeLogosu: LOGO.id })];
      expect(imgSay(sade)).toBe(0);
      expect(imgSay(logolu)).toBe(1);
      expect(logolu).toMatch(/<img src="blob:ornek\/logo" alt=""/);
      // Karo yerine logo; satırın kalanı (işletmenin adı, saat, imza) aynı
      const kalan = (html: string) => html.replace(/^<link[^>]*>/, '').replace(/(<header[^>]*>)<span[\s\S]*?(<div class="min-w-0 flex-1"><h1)/, '$1$2');
      expect(kalan(logolu)).toBe(kalan(sade));
      expect(kalan(sade)).not.toBe(sade);
      const ayar = { ...DISPLAY_DEFAULTS, businessName: 'Ornek', images: [] };
      expect(imgSay(await sayfa('CustomerDisplayPage', ['display-config'], ayar))).toBe(0);
      expect(imgSay(await sayfa('CustomerDisplayPage', ['display-config'], { ...ayar, isletmeLogosu: LOGO.id })), String(kimlik)).toBeGreaterThan(0);
    }
  });

  it('ürün kartının yer tutucusu aynı kural: yüklenen logo, yoksa bugünkü çizim', async () => {
    const { IsletmeLogosu } = await load('src/components/IsletmeLogosu.tsx');
    const html = () => renderToStaticMarkup(createElement(IsletmeLogosu, { tone: '#c08040', className: 'h-10', fallback: createElement('b', null, 'BH') }));
    for (siteUrl of ['', 'https://laffogato.net']) {
      bootLogo = undefined;
      const once = html();
      bootLogo = LOGO.id;
      depoLogo = LOGO;
      const logolu = html();
      expect(imgSay(logolu)).toBe(1);
      expect(logolu).toContain('aria-hidden="true"');
      expect(logolu).not.toMatch(/<svg|BH/);
      depoLogo = null;
      expect(html(), 'logo açılamadı').toBe(once);
    }
  });

  it("ürün kartının yer tutucusu soluktur ama koyu temada kaybolmaz: kırmızı, turuncu ve yeşil logo sahneden ayrılır; tabanlı logo bir kat daha parlamaz", async () => {
    const { IsletmeLogosu } = await load('src/components/IsletmeLogosu.tsx');
    const { pikselOzeti } = await load('shared/isletme-logosu.ts');
    const parlaklik = (c: number[]) => {
      const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    };
    const SAHNE = [0x1e, 0x25, 0x21];
    const sinif = (renk: number[]) => {
      const d = new Uint8ClampedArray(400);
      for (let i = 0; i < 30; i++) d.set([...renk, 255], i * 4);
      bootLogo = LOGO.id;
      depoLogo = { ...LOGO, ...pikselOzeti(d, 100) };
      return /class="([^"]*)"/.exec(renderToStaticMarkup(createElement(IsletmeLogosu, { className: 'h-10' })))![1]!;
    };
    for (const renk of [[185, 28, 28], [194, 65, 12], [15, 118, 110], [29, 78, 216]]) {
      const s = sinif(renk);
      const opaklik = Number((/dark:opacity-(\d+)/.exec(s) ?? /(?:^| )opacity-(\d+)/.exec(s))![1]) / 100;
      const [ustte, zemin] = [parlaklik(renk.map((v, i) => v * opaklik + SAHNE[i]! * (1 - opaklik))), parlaklik(SAHNE)];
      expect(ustte / zemin, String(renk)).toBeGreaterThan(1.9);
      expect(s, 'açık temada soluk').toMatch(/(?:^| )opacity-55(?: |$)/);
    }
    expect(sinif([10, 10, 10])).toContain('dark:bg-white');
    expect(sinif([10, 10, 10])).not.toContain('dark:opacity-');
  });
});

describe('logo: tarayıcı tarafı ve yönetim', () => {
  it('logo fetch ile alınır (demoda da), çizilmeden önce açılır; <img> adresi hiçbir yerde /api değil', () => {
    const kanca = read('src/lib/isletmeLogosu.ts');
    expect(kanca).toContain('await fetch(`/api${musteriGorselYolu(id)}`');
    expect(kanca).toContain('await img.decode()');
    for (const f of ['src/components/display/YuklenenLogo.tsx', 'src/pages/CustomerDisplayPage.tsx', 'src/pages/PickupBoardPage.tsx', 'src/components/IsletmeLogosu.tsx', 'src/pages/admin/DisplayAdmin.tsx']) expect(read(f), f).not.toMatch(/src=[{"'`]+\/api/);
  });

  it('yönetim: yükleme, değiştirme ve kaldırma hemen kaydedilir, iki temada önizlenir', () => {
    const admin = read('src/pages/admin/DisplayAdmin.tsx');
    expect(admin).toContain("put<{ isletmeLogosu: string | null }>('/admin/business-logo', { gorsel })");
    for (const tema of ['porselen', 'gece']) expect(admin).toContain(`'${tema}'`);
    // Logo varken etkisiz kalan "Asil Pos işareti" anahtarı bunu söyler
    expect(admin).toContain('musteriEkraniAyar.logo.isaretIpucu');
    // Çağrı ekranı olmayan şubede (mağaza) kart onu anmaz
    expect(admin).toContain("t(cagri ? 'musteriEkraniAyar.logo.aciklama' : 'musteriEkraniAyar.logo.aciklamaMagaza')");
    for (const s of [tr, en] as Record<string, string>[]) expect(s['musteriEkraniAyar.logo.aciklamaMagaza']).not.toMatch(/çağrı ekranı|call screen/);
  });

  it('hata metinleri ekranın dilinde', async () => {
    const { ISLETME_LOGOSU_METIN } = await load('shared/isletme-logosu.ts');
    for (const m of Object.values(ISLETME_LOGOSU_METIN) as string[]) {
      const ing = sunucuMetni('en', m);
      expect(ing, m).not.toBe(m);
      expect(ing).not.toMatch(/[çğıöşüÇĞİÖŞÜ{}]/);
    }
  });

  it('yeni metinler iki dilde; başlıkların sonunda nokta yok', () => {
    const anahtarlar = Object.keys(tr).filter((k) => k.startsWith('musteriEkraniAyar.logo.')) as (keyof typeof tr)[];
    expect(anahtarlar.length).toBeGreaterThan(8);
    for (const k of anahtarlar) expect((en as Record<string, string>)[k], k).toBeTruthy();
    for (const s of [tr, en] as Record<string, string>[]) expect(s['musteriEkraniAyar.logo.baslik']).not.toMatch(/\.$/);
  });

  it('fişe, etikete, açılış ekranına ve uygulama simgesine girmez', () => {
    const DISARIDA = ['src/lib/print.tsx', 'src/lib/deneme-fisi.tsx', 'src/lib/hediye-fisi.tsx', 'shared/etiket-cizim.ts', 'src/lib/acilis.ts', 'src/components/Acilis.tsx', 'index.html', 'src/components/MarkaKarosu.tsx', 'src/components/AppShell.tsx', 'src/pages/LoginPage.tsx'];
    for (const f of DISARIDA) expect(read(f), f).not.toMatch(/isletmeLogosu|IsletmeLogosu|YuklenenLogo/);
  });
});
