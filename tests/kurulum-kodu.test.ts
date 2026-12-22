import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';
import { ALAN_ADI, ESKI_ENV_ONEKI, ESKI_KURULUM_YOLU } from '@shared/eski-adlar';

/**
 * Şube kurulumu: ladmin'in şubeye özel kurucusu veri klasörüne tek kullanımlık kodu yazar; sunucu kodu ladmin'e verip
 * şubesini ve bağlantılarını alır (server/sync/kurulum-kodu.ts). ladmin sahte fetch'le.
 */

const KOD = 'Abc123_-'.repeat(4);
let h: Harness;
let dir: string;
let envFile: string;

const answer = {
  ok: true,
  sube: { id: 'kadikoy', ad: 'Kadıköy' },
  baglanti: {
    LAFMALIYET_URL: 'https://ladmin.laffogato.net',
    LAFMALIYET_SYNC_SECRET: 's'.repeat(40),
    // ladmin Uzaktan anahtarlarını telde eski adla gönderir (shared/eski-adlar.ts): kasa yeni adla kabul eder
    [`${ESKI_ENV_ONEKI}CLOUD_URL`]: `https://${ALAN_ADI}`,
    [`${ESKI_ENV_ONEKI}CLOUD_SECRET`]: 'c'.repeat(40),
    // Kısa anahtar yazılmaz; listede olmayan anahtar hiç yazılmaz
    LAFFOGATO_SYNC_SECRET: 'kisa',
    TOKENX_CLIENT_SECRET: 'x'.repeat(40),
  },
};

beforeAll(async () => {
  h = await startApp();
  dir = mkdtempSync(join(tmpdir(), 'asilpos-kurulum-'));
  envFile = join(dir, 'ayarlar.env');
  writeFileSync(envFile, '# ayarlar\nLAFFOGATO_URL=\n');
  process.env.ASILPOS_AYAR_DOSYASI = envFile;
});
afterAll(() => {
  delete process.env.ASILPOS_AYAR_DOSYASI;
  h.cleanup();
});

const writeCode = (adres = 'https://ladmin.laffogato.net', kod = KOD) => writeFileSync(join(dir, 'kurulum-kodu.json'), `﻿${JSON.stringify({ adres, kod })}`);
const fakeFetch = (status: number, json: unknown, seen?: { url: string; body: unknown }[]) =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    seen?.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

describe('kurulum kodu dosyası ve ladmin yanıtı', () => {
  it('yalnız https (yerelde http), geçerli kod; yol düşer', async () => {
    const { readKodFile } = await import('../server/sync/kurulum-kodu');
    expect(readKodFile(JSON.stringify({ adres: 'https://ladmin.laffogato.net/panel', kod: KOD }))).toEqual({ adres: 'https://ladmin.laffogato.net', kod: KOD });
    expect(readKodFile(JSON.stringify({ adres: 'http://ladmin.laffogato.net', kod: KOD }))).toBeNull();
    expect(readKodFile(JSON.stringify({ adres: 'http://localhost:3000', kod: KOD }))).toEqual({ adres: 'http://localhost:3000', kod: KOD });
    expect(readKodFile(JSON.stringify({ adres: 'https://ladmin.laffogato.net', kod: 'kisa' }))).toBeNull();
    expect(readKodFile('{bozuk')).toBeNull();
  });

  it('yanıttan yalnız bilinen ve geçerli bağlantılar alınır; şube kimliği biçime uymalı', async () => {
    const { readRedeemAnswer } = await import('../server/sync/kurulum-kodu');
    const r = readRedeemAnswer(answer)!;
    expect(r.sube).toEqual({ id: 'kadikoy', ad: 'Kadıköy' });
    expect(Object.keys(r.edits).sort()).toEqual(['ASILPOS_CLOUD_SECRET', 'ASILPOS_CLOUD_URL', 'LAFMALIYET_SYNC_SECRET', 'LAFMALIYET_URL']);
    // Yeni panel yeni adla gönderirse de alınır; ikisi birden gelirse yenisi geçer
    const yeni = readRedeemAnswer({ ...answer, baglanti: { ASILPOS_CLOUD_URL: 'https://uzak.example', ASILPOS_CLOUD_SECRET: 'y'.repeat(40), [`${ESKI_ENV_ONEKI}CLOUD_SECRET`]: 'e'.repeat(40) } })!;
    expect(yeni.edits).toEqual({ ASILPOS_CLOUD_URL: 'https://uzak.example', ASILPOS_CLOUD_SECRET: 'y'.repeat(40) });
    expect(readRedeemAnswer({ ...answer, sube: { id: 'Kadıköy', ad: 'x' } })).toBeNull();
    expect(readRedeemAnswer({ ok: false })).toBeNull();
  });
});

describe('kodun ladmin’e verilmesi', () => {
  it('internet yoksa kod durur, neden yazılır; sonra yeniden denenir', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    writeCode();
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: (async () => Promise.reject(new Error('ağ yok'))) as typeof fetch });
    expect(out).toMatchObject({ ok: false, hata: expect.stringContaining('ulaşılamadı') });
    expect(out!.kalici).toBeUndefined();
    expect(existsSync(join(dir, 'kurulum-kodu.json'))).toBe(true);
  });

  it('kod verilince şube kimliği ve bağlantılar yazılır, kod bir daha kullanılmaz, denetime düşer', async () => {
    const { redeemInstallCode, kurulumDurumu } = await import('../server/sync/kurulum-kodu');
    const seen: { url: string; body: unknown }[] = [];
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(200, answer, seen) });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: 'https://ladmin.laffogato.net/api/asilpos/kurulum', body: { kod: KOD } });
    expect(out).toMatchObject({ ok: true, sube: { id: 'kadikoy', ad: 'Kadıköy' }, hata: null });
    expect(kurulumDurumu()).toMatchObject({ ok: true });
    const { getSettings } = await import('../server/lib/settings');
    expect(getSettings().branchId).toBe('kadikoy');
    const text = readFileSync(envFile, 'utf8');
    expect(text).toContain(`LAFMALIYET_SYNC_SECRET=${'s'.repeat(40)}`);
    // Dosyada olmayan Uzaktan anahtarları yeni adla yazılır (telde eski adla gelse de)
    expect(text).toContain(`ASILPOS_CLOUD_URL=https://${ALAN_ADI}`);
    expect(text).not.toContain(ESKI_ENV_ONEKI);
    expect(text).not.toContain('TOKENX_CLIENT_SECRET');
    expect(text).toContain('# ayarlar');
    expect(existsSync(join(dir, 'kurulum-kodu.json'))).toBe(false);
    expect(existsSync(join(dir, 'kurulum-kodu.json.kullanildi'))).toBe(true);
    const { db, schema } = await import('../server/db/client');
    const rows = db.select().from(schema.auditLog).all();
    expect(rows.some((r) => r.action === 'settings.branchId' && r.message.includes('Kadıköy'))).toBe(true);
    // Dosya yokken bir şey yapılmaz
    expect(await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(500, {}) })).toBeNull();
  });

  it('ad değişikliğinden önceki panel yeni yolu tanımazsa (404 sayfası) eski yol denenir; panelin kendi 404\'ü yeniden denenmez', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    writeCode();
    const seen: { url: string; body: unknown }[] = [];
    const eskiPanel = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      const eskiYol = new URL(String(url)).pathname === ESKI_KURULUM_YOLU;
      return new Response(eskiYol ? JSON.stringify(answer) : '<!doctype html>', { status: eskiYol ? 200 : 404 });
    }) as typeof fetch;
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: eskiPanel });
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/api/asilpos/kurulum', ESKI_KURULUM_YOLU]);
    expect(seen[1]!.body).toEqual(seen[0]!.body);
    expect(out).toMatchObject({ ok: true, sube: { id: 'kadikoy' } });
    // Kod geçersiz: panelin kendi yanıtı (`ok: false`), eski yol denenmez, kod kalkar
    writeCode();
    seen.length = 0;
    const out2 = await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(404, { ok: false, error: 'Kurulum kodu bulunamadı' }, seen) });
    expect(seen).toHaveLength(1);
    expect(out2).toMatchObject({ ok: false, kalici: true, hata: expect.stringContaining('Kurulum kodu bulunamadı') });
    expect(existsSync(join(dir, 'kurulum-kodu.json'))).toBe(false);
    // Panel kodu kullanılmış sayıp şubeyi bulamadı: eski yol "kullanılmış" (410) derdi, asıl neden kalır
    writeCode();
    seen.length = 0;
    const subeYok = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      const eskiYol = new URL(String(url)).pathname === ESKI_KURULUM_YOLU;
      return Response.json(eskiYol ? { ok: false, error: 'Bu kurulum bağlantısı kullanılmış' } : { ok: false, error: 'Şube bulunamadı' }, { status: eskiYol ? 410 : 404 });
    }) as typeof fetch;
    const out3 = await redeemInstallCode({ dataDir: dir, fetchImpl: subeYok });
    expect(seen.map((s) => new URL(s.url).pathname)).toEqual(['/api/asilpos/kurulum']);
    expect(out3).toMatchObject({ ok: false, kalici: true, hata: expect.stringContaining('Şube bulunamadı') });
    // İki yolda da 404 sayfası (panel yok ya da adres yanlış): kalıcı hata
    writeCode();
    seen.length = 0;
    const sayfa = (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response('<!doctype html>', { status: 404 });
    }) as typeof fetch;
    const out4 = await redeemInstallCode({ dataDir: dir, fetchImpl: sayfa });
    expect(seen).toHaveLength(2);
    expect(out4).toMatchObject({ ok: false, kalici: true });
  });

  it('kullanılmış ya da süresi dolmuş kod kalıcı hatadır: dosya kalkar, yeniden denenmez', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    writeCode();
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(410, { error: 'Bu kurulum bağlantısı kullanılmış' }) });
    expect(out).toMatchObject({ ok: false, kalici: true, hata: expect.stringContaining('kullanılmış') });
    expect(existsSync(join(dir, 'kurulum-kodu.json'))).toBe(false);
  });

  it('şube kimliği kilitliyse (lafmaliyet gün kabul etti) ve farklıysa değişmez, alarm', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    const { getSettings, setSyncState } = await import('../server/lib/settings');
    setSyncState('lafmaliyet.push', { lastSuccessAt: Date.now() });
    writeCode();
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(200, { ...answer, sube: { id: 'moda', ad: 'Moda' } }) });
    expect(out).toMatchObject({ ok: false, kilitli: true });
    expect(getSettings().branchId).toBe('kadikoy');
  });
});

/**
 * `kurulum.sube` son denemenin kaydıdır; mağazanın adı da oradan okunur (0.97.0). Başarısız deneme, şubesi değişmeyen
 * kasanın bilinen adını düşürmez
 */
describe('başarısız deneme şubenin bilinen adını silmez', () => {
  const adlar = async () => {
    const { getSettings, panelinSubeAdi } = await import('../server/lib/settings');
    const { subeAdi } = await import('../server/lib/sube');
    const s = getSettings();
    return [s.businessName, s.receiptHeader, subeAdi(), panelinSubeAdi(s.branchId)];
  };
  const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
  const HEPSI = (ad: string) => [ad, ad, ad, ad];
  const internetYok = (async () => {
    throw new Error('fetch failed');
  }) as typeof fetch;

  it('internet yok, bozuk dosya, anlaşılmayan yanıt, 404 ve 410: ad kalır, kart son denemenin hatasını söyler', async () => {
    const { redeemInstallCode, kurulumGorunumu } = await import('../server/sync/kurulum-kodu');
    const { setSyncState, updateSettings } = await import('../server/lib/settings');
    setSyncState('lafmaliyet.push', {});
    updateSettings({ branchId: null } as never);
    setSyncState('panel.profil', { uygulanan: MAGAZA, bekleyen: null, at: 1 });
    writeCode();
    expect(await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(200, { ok: true, baglanti: {}, sube: { id: 'ornek', ad: 'Ornek Magaza' }, profil: MAGAZA }) })).toMatchObject({ ok: true });
    expect(await adlar()).toEqual(HEPSI('Ornek Magaza'));
    for (const [neden, fetchImpl, hata] of [
      ['internet yok', internetYok, 'ulaşılamadı'],
      ['anlaşılmayan yanıt', fakeFetch(200, { ok: true }), 'anlaşılmadı'],
      ['yanlış kod', fakeFetch(404, { ok: false, error: 'Kurulum kodu bulunamadı' }), 'bulunamadı'],
      ['kullanılmış kod', fakeFetch(410, { ok: false, error: 'Bu kurulum bağlantısı kullanılmış' }), 'kullanılmış'],
      ['yine internet yok', internetYok, 'ulaşılamadı'],
    ] as const) {
      writeCode();
      expect(await redeemInstallCode({ dataDir: dir, fetchImpl }), neden).toMatchObject({ ok: false });
      expect(await adlar(), neden).toEqual(HEPSI('Ornek Magaza'));
      expect(kurulumGorunumu(dir), neden).toMatchObject({ sube: 'ornek', subeAdi: 'Ornek Magaza', durum: { ok: false, sube: null, hata: expect.stringContaining(hata) } });
    }
    writeFileSync(join(dir, 'kurulum-kodu.json'), '{bozuk');
    await redeemInstallCode({ dataDir: dir });
    expect(await adlar()).toEqual(HEPSI('Ornek Magaza'));
  });

  it('kilitli kasaya başka şubenin kodu verilirse kendi adı kalır; sonraki başarılı kurulumun adı geçer', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    const { setSyncState } = await import('../server/lib/settings');
    const ver = async (sube: { id: string; ad: string }) => {
      writeCode();
      return redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(200, { ok: true, baglanti: {}, sube, profil: MAGAZA }) });
    };
    setSyncState('lafmaliyet.push', { lastSuccessAt: Date.now() });
    expect(await ver({ id: 'baska', ad: 'Baska Magaza' })).toMatchObject({ ok: false, kilitli: true });
    expect(await adlar()).toEqual(HEPSI('Ornek Magaza'));
    expect(await ver({ id: 'ornek', ad: 'Ornek Magaza Sahil' })).toMatchObject({ ok: true });
    expect(await adlar()).toEqual(HEPSI('Ornek Magaza Sahil'));
    // Başka şubeye geçen kasa eski şubenin adını taşımaz
    setSyncState('lafmaliyet.push', {});
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ branchId: 'yeni' });
    expect((await adlar())[0]).toBe('');
    writeCode();
    await redeemInstallCode({ dataDir: dir, fetchImpl: internetYok });
    expect((await adlar())[0]).toBe('');
    setSyncState('panel.profil', {});
  });
});
