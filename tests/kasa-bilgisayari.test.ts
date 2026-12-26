import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ESKI_URUN_ADI } from '@shared/eski-adlar';
import { ASILPOS_ISARET, ASILPOS_KARO } from '../src/lib/imza';
import { etkinSaatler, KASA_BILGISAYARI_OGELERI, type KasaBilgisayariOgesi, KULLANICI_OGELERI, MAKINE_OGELERI, ogeVarsayilani } from '@shared/kasa-bilgisayari';
import { type Harness, startApp } from './harness';
import { turkcesi } from './kurulum-metni';

/**
 * Kasa bilgisayarı modu (28 Kasım 2026, sahibin isteği: "PC'yi doğrudan AsilPOS sürümüne geçir; ana masaüstü ekranını
 * AsilPOS için düzenle, sistemi güzelleştir, estetikleştir, hızlandır"; docs/05-KASA-BILGISAYARI.md §10):
 * - sunucu: ayar, iki yönetim ucu (yetki ayar.yonet, denetim kaydı, sabit öğe listesi dışı 422), yalnız bu bilgisayardan
 *   iki uç (yerel ağ 403), Windows kurulumu değilse "desteklenmiyor";
 * - varsayılan: var olan kurulumda KAPALI (Marina'da güncellemeyle hiçbir Windows ayarı değişmez), yeni kurulumun işaretiyle
 *   açık; işaret ayar varken ve kasanın geçmişi varken yok sayılır;
 * - sunucu bekçisinin makine bölümü (bilgisayar-modu.mjs): sahte çalıştırıcıyla; mod hiç açılmamışsa betik çalışmaz;
 * - betik (kasa-bilgisayari.ps1) ve kasa bekçisi (kasa-yazici.ps1) metin denetimleri: ASCII, PowerShell 5.1, sabit liste,
 *   önceki değer ikinci uygulamada ezilmez, soru ve izin istemez; kurulumlar ve kaldırıcılar; pakete giriş;
 * - uyarı sesleri hoparlörde (`hoparlor`, 30 Kasım 2026): varsayılan kapalı, istek ve görünüm, -Denetle ve kasa bekçisi.
 * Gerçek Windows'ta ci-kurulum.mjs (0b, D7, G1-G4, F2c, F2b, F7, F7b) dener.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const root = new URL('../', import.meta.url);
const K = 'scripts/kasa/windows/kurulum/';
const read = (p: string) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n');
const load = (f: string) => import(/* @vite-ignore */ new URL(`${K}${f}`, root).href) as Promise<Record<string, any>>;
const between = (s: string, a: string, b: string) => {
  const i = s.indexOf(a);
  expect(i, a).toBeGreaterThanOrEqual(0);
  const j = s.indexOf(b, i + a.length);
  expect(j, b).toBeGreaterThan(i);
  return s.slice(i, j);
};

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => {
  delete process.env.ASILPOS_STDIN_CONTROL;
  h.cleanup();
});

const modDir = () => join(process.env.ASILPOS_DATA_DIR!, 'bilgisayar-modu');
const istek = () => JSON.parse(readFileSync(join(modDir(), 'istek.json'), 'utf8'));
async function fromAddr(addr: string | null, path: string, init: RequestInit = {}) {
  const { createApp } = await import('../server/app');
  const env = addr ? { incoming: { socket: { remoteAddress: addr } } } : undefined;
  return createApp().request(`/api${path}`, init, env);
}
type View = { destek: boolean; acik: boolean; yeniKurulum: number | null; degisti: number | null; sonAcilis: { ms: number; at: number } | null; ogeler: { id: string; durum: string; istenen: boolean; neden: string | null; bolum: string }[] };

describe('varsayılan ve yeni kurulumun işareti', () => {
  it('var olan kurulumda kapalı: ayar yok, kart her öğeyi kapalı gösterir; Windows kurulumu değilse "desteklenmiyor"', async () => {
    delete process.env.ASILPOS_STDIN_CONTROL;
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(v).toMatchObject({ destek: false, acik: false, yeniKurulum: null, degisti: null, sonAcilis: null });
    expect(v.ogeler.map((o) => o.id)).toEqual([...KASA_BILGISAYARI_OGELERI]);
    // Öğeler varsayılan açık; uyarı sesleri (hoparlor) varsayılan kapalı
    expect(v.ogeler.every((o) => o.durum === 'kapali' && o.istenen === ogeVarsayilani(o.id as KasaBilgisayariOgesi))).toBe(true);
    expect(v.ogeler.filter((o) => !o.istenen).map((o) => o.id)).toEqual(['hoparlor']);
    expect(v.ogeler.filter((o) => o.bolum === 'makine').map((o) => o.id)).toEqual([...MAKINE_OGELERI]);
    // Ayar ekranının genel ucu bu ayarı yazamaz (yalnız kendi ucu, denetimle)
    await h.ok('patron', 'PUT', '/admin/settings', { kasaBilgisayari: { acik: true } });
    expect((await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari')).acik).toBe(false);
  });

  it('Windows kurulumu değilken işaret de okunmaz; yazma 409', async () => {
    delete process.env.ASILPOS_STDIN_CONTROL;
    const { yeniKurulumIsaretiniAl } = await import('../server/lib/kasa-bilgisayari');
    mkdirSync(modDir(), { recursive: true });
    writeFileSync(join(modDir(), 'yeni-kurulum.json'), '{"by":"kurulum"}');
    expect(yeniKurulumIsaretiniAl()).toBeNull();
    expect(existsSync(join(modDir(), 'yeni-kurulum.json'))).toBe(true);
    expect(await h.call('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true })).toMatchObject({ status: 409, json: { code: 'not_installed' } });
    expect(existsSync(join(modDir(), 'istek.json'))).toBe(false);
  });

  it('yeni kurulumun işareti modu açar (ayar yok, kasanın geçmişi yok): işaret silinir, bekçiye istek, denetim kaydı', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    const { yeniKurulumIsaretiniAl } = await import('../server/lib/kasa-bilgisayari');
    expect(yeniKurulumIsaretiniAl(undefined, 1_795_000_000_000)).toBe('[kasa bilgisayarı] yeni kurulum: mod açık başladı');
    expect(existsSync(join(modDir(), 'yeni-kurulum.json'))).toBe(false);
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(v).toMatchObject({ destek: true, acik: true, yeniKurulum: 1_795_000_000_000, degisti: 1_795_000_000_000 });
    // Mod açık başlar ama uyarı sesleri öğesi kapalı kalır (ses çıkışı kendiliğinden değişmez)
    expect(v.ogeler.filter((o) => o.id !== 'hoparlor').every((o) => o.durum === 'bekliyor')).toBe(true);
    expect(v.ogeler.find((o) => o.id === 'hoparlor')).toMatchObject({ istenen: false, durum: 'kapali' });
    const k = (await (await fromAddr('127.0.0.1', '/kasa/bilgisayar-modu')).json()) as { ogeler: string[] };
    expect(k.ogeler).toEqual(KULLANICI_OGELERI.filter((o) => o !== 'hoparlor'));
    expect(istek()).toMatchObject({ at: 1_795_000_000_000, by: 'kurulum', acik: true, ogeler: [...MAKINE_OGELERI], etkin: { bas: 7, bit: 1 }, sube: 'Marina' });
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=5');
    expect(audit.some((a) => a.action === 'ayar.kasa_bilgisayari' && a.message.startsWith('Yeni kurulum: kasa bilgisayarı modu açık başladı'))).toBe(true);
    // İşaret yoksa bir şey yapılmaz
    expect(yeniKurulumIsaretiniAl()).toBeNull();
  });

  it('ayar zaten varsa işaret yok sayılır; kasanın geçmişi varsa da (kaldırılıp yeniden kurulan eski kasa kapalı kalır)', async () => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
    const { yeniKurulumIsaretiniAl } = await import('../server/lib/kasa-bilgisayari');
    writeFileSync(join(modDir(), 'yeni-kurulum.json'), '{}');
    expect(yeniKurulumIsaretiniAl()).toBe('[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: ayar zaten var');
    expect(existsSync(join(modDir(), 'yeni-kurulum.json'))).toBe(false);
    // Ayar satırı silinir, gün açılır (kasanın geçmişi): işaret yine modu açmaz
    const { db, schema } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    db.delete(schema.settings).where(eq(schema.settings.key, 'kasaBilgisayari')).run();
    (await import('../server/lib/settings')).updateSettings({});
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    writeFileSync(join(modDir(), 'yeni-kurulum.json'), '{}');
    expect(yeniKurulumIsaretiniAl()).toBe('[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: kasanın geçmişi var');
    expect((await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari')).acik).toBe(false);
  });
});

describe('yönetim uçları', () => {
  beforeAll(() => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
  });

  it('yetki ayar.yonet: garson ve kasiyer göremez, değiştiremez', async () => {
    for (const who of ['garson', 'kasa']) {
      expect((await h.call(who, 'GET', '/admin/kasa-bilgisayari')).status).toBe(403);
      expect((await h.call(who, 'PUT', '/admin/kasa-bilgisayari', { acik: true })).status).toBe(403);
    }
  });

  it('sabit öğe listesi dışındaki istek reddedilir (422); hiçbir şey yazılmaz', async () => {
    rmSync(join(modDir(), 'istek.json'), { force: true });
    for (const bad of [{ acik: true, ogeler: { uydurma: true } }, { acik: true, komut: 'powercfg /x' }, { acik: 'evet' }, { ogeler: { guc: true } }, { acik: true, ogeler: { guc: 'C:\\\\x.ps1' } }]) {
      const r = await h.call<{ code: string }>('patron', 'PUT', '/admin/kasa-bilgisayari', bad);
      expect(r.status, JSON.stringify(bad)).toBe(422);
    }
    expect(existsSync(join(modDir(), 'istek.json'))).toBe(false);
  });

  it('aç ve öğe kapat: istek yalnız sabit makine öğeleri, iki saat ve şubenin adı; denetim kaydı; müdür de değiştirir', async () => {
    const v = await h.ok<View>('mudur', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { ag: false, duvarKagidi: false } });
    expect(v.acik).toBe(true);
    expect(v.ogeler.find((o) => o.id === 'ag')).toMatchObject({ istenen: false, durum: 'kapali' });
    expect(v.ogeler.find((o) => o.id === 'guc')).toMatchObject({ istenen: true, durum: 'bekliyor' });
    const r = istek();
    expect(Object.keys(r).sort()).toEqual(['acik', 'at', 'by', 'etkin', 'ogeler', 'sube']);
    expect(r).toMatchObject({ acik: true, ogeler: ['guc', 'etkinSaatler', 'kenarKaydirma', 'kilitEkrani'], sube: 'Marina' });
    expect(r.at).toBe(v.degisti);
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=5');
    expect(audit.find((a) => a.action === 'ayar.kasa_bilgisayari')?.message).toMatch(/kasa bilgisayarı modunu (açtı|değiştirdi)/);
    // Kasa bekçisinin sorusu kullanıcı öğelerini (kapatılan hariç) ve aynı istek numarasını verir
    const k = (await (await fromAddr('127.0.0.1', '/kasa/bilgisayar-modu')).json()) as { ogeler: string[]; istek: number; acik: boolean };
    expect(k).toMatchObject({ acik: true, istek: v.degisti, ogeler: KULLANICI_OGELERI.filter((o) => o !== 'duvarKagidi' && o !== 'hoparlor') });
  });

  it('bekçinin durum dosyası: bu isteğe aitse uygulandı / uygulanamadı (nedeniyle); eski isteğinki bekliyor; bilinmeyen öğe düşer', async () => {
    const v0 = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    const yaz = (istekNo: number | null) =>
      writeFileSync(
        join(modDir(), 'durum.json'),
        JSON.stringify({ v: 1, bolum: 'makine', islem: 'uygula', at: '2026-11-28T09:00:00+03:00', istek: istekNo, derleme: '1795100000', ogeler: { guc: { durum: 'uygulandi', at: 'x' }, kilitEkrani: { durum: 'uygulanamadi', neden: 'Windows Home (Core)' }, duvarKagidi: { durum: 'uygulandi' }, uydurma: { durum: 'uygulandi' } } }),
      );
    yaz(v0.degisti);
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(v.ogeler.find((o) => o.id === 'guc')?.durum).toBe('uygulandi');
    expect(v.ogeler.find((o) => o.id === 'kilitEkrani')).toMatchObject({ durum: 'uygulanamadi', neden: 'Windows Home (Core)' });
    // Kullanıcı bölümü makine dosyasından okunmaz
    expect(v.ogeler.find((o) => o.id === 'ekranKoruyucu')?.durum).toBe('bekliyor');
    expect(v.ogeler.some((o) => o.id === 'uydurma')).toBe(false);
    yaz(1);
    expect((await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari')).ogeler.find((o) => o.id === 'guc')?.durum).toBe('bekliyor');
  });

  it('kapanış saati değişince (mod açık) bekçiye yeni Windows Update saatleri gider', async () => {
    rmSync(join(modDir(), 'istek.json'), { force: true });
    await h.ok('patron', 'PUT', '/admin/settings', { closingTime: '22:00' });
    expect(istek().etkin).toEqual({ bas: 7, bit: 23 });
    await h.ok('patron', 'PUT', '/admin/settings', { closingTime: null });
    expect(istek().etkin).toEqual({ bas: 7, bit: 1 });
  });

  it('Eski hâline döndür (acik: false): istek kapalı, makine öğesi yok; denetim kaydına düşer', async () => {
    const v = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: false });
    expect(v.acik).toBe(false);
    expect(istek()).toMatchObject({ acik: false, ogeler: [] });
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=5');
    expect(audit.find((a) => a.action === 'ayar.kasa_bilgisayari')?.message).toMatch(/eski hâline döndürdü/);
    const k = (await (await fromAddr('127.0.0.1', '/kasa/bilgisayar-modu')).json()) as { ogeler: string[]; acik: boolean };
    expect(k).toMatchObject({ acik: false, ogeler: [] });
  });
});

describe('yalnız bu bilgisayardan: kasa bekçisinin sorusu ve bildirimi', () => {
  beforeAll(() => {
    process.env.ASILPOS_STDIN_CONTROL = '1';
  });

  it('yerel ağ ve Tailscale 403; oturumsuz yalnız loopback', async () => {
    for (const addr of ['192.168.1.20', '100.101.7.9', null]) {
      expect((await fromAddr(addr, '/kasa/bilgisayar-modu')).status).toBe(403);
      expect((await fromAddr(addr, '/kasa/bilgisayar-durumu', { method: 'POST', body: '{}' })).status).toBe(403);
    }
    for (const addr of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) expect((await fromAddr(addr, '/kasa/bilgisayar-modu')).status).toBe(200);
  });

  it('yanıt ASCII JSON (PowerShell 5.1): şubenin adındaki Türkçe harf kaçışla gider', async () => {
    const { setSyncState } = await import('../server/lib/settings');
    setSyncState('kurulum.sube', { sube: { id: 'marina', ad: 'Marina Işıklar' } });
    const r = await fromAddr('127.0.0.1', '/kasa/bilgisayar-modu');
    const raw = Buffer.from(await r.arrayBuffer());
    expect([...raw].every((b) => b < 0x80)).toBe(true);
    expect(JSON.parse(raw.toString('ascii'))).toMatchObject({ destek: true, sube: 'Marina Işıklar' });
  });

  it('bildirim: kullanıcı bölümü ve son açılış süresi saklanır, kartta görünür; bilinmeyen öğe ve bozuk gövde zarar vermez', async () => {
    const v0 = await h.ok<View>('patron', 'PUT', '/admin/kasa-bilgisayari', { acik: true, ogeler: { ag: true, duvarKagidi: true } });
    const govde = {
      kullanici: { v: 1, bolum: 'kullanici', islem: 'uygula', at: '2026-11-28T09:00:01+03:00', istek: v0.degisti, derleme: '1795100000', ogeler: { duvarKagidi: { durum: 'uygulandi' }, bildirimler: { durum: 'uygulanamadi', neden: 'erişim reddedildi' }, guc: { durum: 'uygulandi' }, komut: { durum: 'uygulandi' } } },
      acilis: { ms: 4200, at: '2026-11-28 09:00:00.123' },
    };
    const r = await fromAddr('127.0.0.1', '/kasa/bilgisayar-durumu', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde) });
    expect(await r.json()).toEqual({ ok: true, kullanici: true, acilis: true });
    const v = await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari');
    expect(v.ogeler.find((o) => o.id === 'duvarKagidi')?.durum).toBe('uygulandi');
    expect(v.ogeler.find((o) => o.id === 'bildirimler')).toMatchObject({ durum: 'uygulanamadi', neden: 'erişim reddedildi' });
    // Makine öğesi kullanıcı bildiriminden okunmaz
    expect(v.ogeler.find((o) => o.id === 'guc')?.durum).toBe('bekliyor');
    expect(v.sonAcilis).toEqual({ ms: 4200, at: Date.parse('2026-11-28T09:00:00') });
    for (const body of ['bozuk', '{"acilis":{"ms":-5,"at":"dün"}}', JSON.stringify({ kullanici: 'x' })]) {
      const b = await fromAddr('127.0.0.1', '/kasa/bilgisayar-durumu', { method: 'POST', body });
      expect(b.status).toBe(200);
    }
    expect((await h.ok<View>('patron', 'GET', '/admin/kasa-bilgisayari')).sonAcilis?.ms).toBe(4200);
    const big = await fromAddr('127.0.0.1', '/kasa/bilgisayar-durumu', { method: 'POST', headers: { 'content-length': '20000' }, body: 'x'.repeat(20000) });
    expect(big.status).toBe(413);
  });

  it('Windows kurulumu değilse soru "destek: false", bildirim 409', async () => {
    delete process.env.ASILPOS_STDIN_CONTROL;
    expect(await (await fromAddr('127.0.0.1', '/kasa/bilgisayar-modu')).json()).toEqual({ destek: false });
    expect((await fromAddr('127.0.0.1', '/kasa/bilgisayar-durumu', { method: 'POST', body: '{}' })).status).toBe(409);
    process.env.ASILPOS_STDIN_CONTROL = '1';
  });
});

describe('Windows Update etkin saatleri', () => {
  it('kapanıştan bir saat sonrasına kadar; yoksa 07:00 ile 01:00; Windows\'un 18 saat sınırı', () => {
    expect(etkinSaatler(null)).toEqual({ bas: 7, bit: 1 });
    expect(etkinSaatler('23:30')).toEqual({ bas: 7, bit: 1 });
    expect(etkinSaatler('00:00')).toEqual({ bas: 7, bit: 1 });
    expect(etkinSaatler('22:00')).toEqual({ bas: 7, bit: 23 });
    expect(etkinSaatler('01:00')).toEqual({ bas: 8, bit: 2 });
    expect(etkinSaatler('06:00')).toEqual({ bas: 13, bit: 7 });
    expect(etkinSaatler('25:00')).toEqual({ bas: 7, bit: 1 });
  });
});

describe('sunucu bekçisinin makine bölümü (bilgisayar-modu.mjs)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  async function setup(platform = 'win32', build = 1_795_100_000) {
    const { createComputerMode } = await load('bilgisayar-modu.mjs');
    const home = mkdtempSync(join(tmpdir(), 'asilpos-mod-'));
    dirs.push(home);
    const appDir = join(home, 'app');
    mkdirSync(appDir);
    writeFileSync(join(appDir, 'kasa-bilgisayari.ps1'), '# betik');
    const runs: string[][] = [];
    const logs: string[] = [];
    const run = async (args: string[]) => {
      runs.push(args);
      return { code: 0, out: 'OGE guc uygulandi\r\nTAMAM makine uygula: 1 uygulandi\r\nbaska satir' };
    };
    const mode = createComputerMode({ home, appDir, build, log: (s: string) => logs.push(s), platform, run });
    return { home, appDir, mode, runs, logs, dir: join(home, 'bilgisayar-modu') };
  }
  const yaz = (dir: string, f: string, v: unknown) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, f), JSON.stringify(v));
  };

  it('Marina: istek, istenen ve önceki değer yokken betik hiç çalışmaz', async () => {
    const t = await setup();
    expect(t.mode.start()).toBeNull();
    expect(t.mode.take()).toBeNull();
    await t.mode.idle();
    expect(t.runs).toEqual([]);
    expect(existsSync(t.dir)).toBe(false);
  });

  it('istek alınır, silinir, istenen saklanır; betik yalnız sabit öğelerle, şubenin adı base64', async () => {
    const t = await setup();
    yaz(t.dir, 'istek.json', { at: 1_795_000_000_000, by: 'p', acik: true, ogeler: ['kilitEkrani', 'guc'], etkin: { bas: 7, bit: 23 }, sube: 'Marina Işık' });
    await t.mode.take();
    expect(existsSync(join(t.dir, 'istek.json'))).toBe(false);
    expect(JSON.parse(readFileSync(join(t.dir, 'istenen.json'), 'utf8'))).toMatchObject({ acik: true, ogeler: ['guc', 'kilitEkrani'] });
    expect(t.runs).toHaveLength(1);
    const a = t.runs[0]!;
    expect(a.slice(0, 6)).toEqual(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(t.appDir, 'kasa-bilgisayari.ps1')]);
    expect(a).toContain('-Uygula');
    expect(a[a.indexOf('-Bolum') + 1]).toBe('Makine');
    expect(a[a.indexOf('-Ogeler') + 1]).toBe('guc,kilitEkrani');
    expect(a[a.indexOf('-EtkinBitis') + 1]).toBe('23');
    expect(a[a.indexOf('-Istek') + 1]).toBe('1795000000000');
    expect(a[a.indexOf('-Derleme') + 1]).toBe('1795100000');
    expect(Buffer.from(a[a.indexOf('-SubeB64') + 1]!, 'base64').toString('utf8')).toBe('Marina Işık');
    expect(t.logs.some((l) => l.includes('OGE guc uygulandi'))).toBe(true);
    expect(t.logs.some((l) => l.includes('baska satir'))).toBe(false);
  });

  it('sabit liste dışında öğe, bozuk saat ya da komut taşıyan istek: betik çalışmaz ya da saat varsayılana döner', async () => {
    const { parseModeRequest } = await load('bilgisayar-modu.mjs');
    expect(parseModeRequest({ at: 1, acik: true, ogeler: ['guc', 'duvarKagidi'], etkin: { bas: 7, bit: 1 } })).toBeNull();
    expect(parseModeRequest({ at: 1, acik: true, ogeler: ['guc; Remove-Item C:\\'] })).toBeNull();
    expect(parseModeRequest({ at: 1, acik: 'evet', ogeler: [] })).toBeNull();
    expect(parseModeRequest({ at: 1, acik: true, ogeler: ['guc'], etkin: { bas: 7, bit: 7 } }).etkin).toEqual({ bas: 7, bit: 1 });
    expect(parseModeRequest({ at: 1, acik: true, ogeler: ['guc'], etkin: { bas: 2, bit: 23 } }).etkin).toEqual({ bas: 7, bit: 1 });
    // Şubenin adında tırnak ve noktalı virgül kalmaz (betiğe base64 gider, yalnız duvar kâğıdına yazılır)
    expect(parseModeRequest({ at: 1, acik: true, ogeler: ['guc'], sube: 'A"; & calc.exe' }).sube).toBe('A & calc.exe');
    expect(parseModeRequest({ at: 1, acik: false, ogeler: ['guc'] }).ogeler).toEqual([]);
    const t = await setup();
    yaz(t.dir, 'istek.json', { at: 2, acik: true, ogeler: ['uydurma'] });
    expect(t.mode.take()).toBeNull();
    expect(t.runs).toEqual([]);
    expect(t.logs.some((l) => l.includes('istek anlaşılamadı'))).toBe(true);
  });

  it('kapatma: önceki değer yoksa (hiç uygulanmamış) betik çalışmaz; varsa -GeriAl', async () => {
    const t = await setup();
    yaz(t.dir, 'istek.json', { at: 3, acik: false, ogeler: [] });
    await t.mode.take();
    expect(t.runs).toEqual([]);
    yaz(t.dir, 'onceki.json', { v: 1, ogeler: { guc: {} } });
    yaz(t.dir, 'istek.json', { at: 4, acik: false, ogeler: [] });
    await t.mode.take();
    expect(t.runs).toHaveLength(1);
    expect(t.runs[0]).toContain('-GeriAl');
    expect(t.runs[0]).not.toContain('-Ogeler');
  });

  it('her yeni derlemeden sonra bir kez: durum dosyasının derlemesi aynıysa yeniden uygulanmaz', async () => {
    const t = await setup('win32', 1_795_200_000);
    yaz(t.dir, 'istenen.json', { at: 5, acik: true, ogeler: ['guc'], etkin: { bas: 7, bit: 1 }, sube: '' });
    yaz(t.dir, 'durum.json', { derleme: '1795100000' });
    await t.mode.start();
    expect(t.runs).toHaveLength(1);
    yaz(t.dir, 'durum.json', { derleme: '1795200000' });
    expect(t.mode.start()).toBeNull();
    expect(t.runs).toHaveLength(1);
  });

  it('Windows değilse (Mac, paket denemesi) betik çalışmaz, söylenir', async () => {
    const t = await setup('darwin');
    yaz(t.dir, 'istek.json', { at: 6, acik: true, ogeler: ['guc'] });
    await t.mode.take();
    expect(t.runs).toEqual([]);
    expect(t.logs.some((l) => l.includes('bu bilgisayarda çalışmaz'))).toBe(true);
  });

  it('bekçi istek dosyasını izler, açılışta bekleyeni ve yeni derlemeyi işler; deneme bekçisi ve paket denemesi dokunmaz', () => {
    const bekci = read(`${K}bekci.mjs`);
    expect(bekci).toContain("import { createComputerMode } from './bilgisayar-modu.mjs';");
    expect(bekci).toContain("updater && process.env.ASILPOS_PAKET_DENEME !== '1' ? createComputerMode(");
    expect(bekci).toMatch(/watchFile\(computerMode\.paths\.istek, \{ interval: 2000 \}/);
    expect(bekci.indexOf('computerMode?.start()')).toBeGreaterThan(bekci.indexOf('takeRequest();\n// Kasa bilgisayarı modu'));
  });
});

/** Windows PowerShell 5.1'de olmayan sözdizimi (tests/web-kurucu.test.ts'teki denetimin aynısı) */
function ps51Problems(src: string): string[] {
  const code = src
    .split('\n')
    .map((l) => l.replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""').replace(/#.*$/, ''))
    .join('\n');
  const bad: string[] = [];
  if (src.includes("@'") || src.includes('@"')) bad.push('burada-dize');
  for (const [re, name] of [
    [/\?\?/, '??'],
    [/\?\./, '?.'],
    [/\?\[/, '?['],
    [/&&/, '&&'],
    [/\|\|/, '||'],
    [/\s\?\s/, '? :'],
    [/-Parallel\b/i, '-Parallel'],
  ] as const) {
    if (re.test(code)) bad.push(name);
  }
  for (const [open, close] of ['()', '{}', '[]']) {
    let depth = 0;
    for (const ch of code) {
      if (ch === open) depth++;
      if (ch === close) depth--;
      if (depth < 0) break;
    }
    if (depth !== 0) bad.push(`dengesiz ${open}${close}`);
  }
  return bad;
}

describe('betik: kasa-bilgisayari.ps1', () => {
  const raw = readFileSync(new URL(`${K}kasa-bilgisayari.ps1`, root), 'latin1');
  const ps1 = read(`${K}kasa-bilgisayari.ps1`);
  const liste = (ad: string) => {
    const m = new RegExp(`^\\$${ad} = @\\(([^)]*)\\)`, 'm').exec(ps1);
    return [...(m?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };

  it('ASCII ve CRLF; Windows PowerShell 5.1 sözdizimi', () => {
    expect(/^[\x00-\x7f]*$/.test(raw)).toBe(true);
    expect(raw.includes('\r\n') && !/[^\r]\n/.test(raw)).toBe(true);
    expect(ps51Problems(ps1)).toEqual([]);
  });

  it('sabit öğe listesi paylaşılan listeyle ve bekçininkiyle aynı; bilinmeyen öğe adı hiçbir şey yapmadan çıkar', async () => {
    expect(liste('MAKINE')).toEqual([...MAKINE_OGELERI]);
    expect(liste('KULLANICI')).toEqual([...KULLANICI_OGELERI]);
    const { MAKINE_OGELERI: bm, KULLANICI_OGELERI: bk } = await load('bilgisayar-modu.mjs');
    expect(bm).toEqual([...MAKINE_OGELERI]);
    expect(bk).toEqual([...KULLANICI_OGELERI]);
    const ogeler = between(ps1, '$Istenen = $null', '$kipler = ');
    expect(ogeler).toContain("if (-not (($MAKINE + $KULLANICI) -ccontains $t)) {");
    expect(ogeler).toMatch(/Write-Output \('HATA bilinmeyen oge: ' \+ \$t\)\n\s+exit 2/);
    // Kasa bekçisi de yalnız sabit kullanıcı öğelerini geçirir
    const ky = read(`${K}kasa-yazici.ps1`);
    expect(ky).toContain(`$KullaniciOgeleri = @(${KULLANICI_OGELERI.map((o) => `'${o}'`).join(', ')})`);
    expect(between(ky, 'function Sync-BilgisayarModu', '\n}\n')).toContain('$ogeler = @(@($m.ogeler) | Where-Object { $KullaniciOgeleri -ccontains [string]$_ })');
  });

  it('sunucudan komut ya da yol çalıştırılmaz: parametreler sınırlı ve doğrulanmış, ifade çalıştırma yok', () => {
    const param = between(ps1, 'param(', '\n)\n');
    for (const p of ["[ValidatePattern('^[A-Za-z0-9+/=]{0,200}$')][string]$SubeB64", "[ValidatePattern('^\\d{0,15}$')][string]$Istek", "[ValidatePattern('^\\d{0,12}$')][string]$Derleme", '[ValidateRange(0, 23)][int]$EtkinBaslangic', "[ValidateSet('Hepsi', 'Makine', 'Kullanici')][string]$Bolum"]) {
      expect(param, p).toContain(p);
    }
    for (const t of ['Invoke-Expression', 'iex ', 'DownloadString', 'Invoke-WebRequest', 'Invoke-RestMethod', 'Start-Process', '[scriptblock]::Create']) expect(ps1, t).not.toContain(t);
    // Derleme yalnız bir yerde ve SABİT kaynaktan (uyarı sesleri): kaynak yalnız tek tırnaklı düz satırlar, araya değişken girmez
    expect(ps1.match(/Add-Type -TypeDefinition/g)).toHaveLength(1);
    expect(between(ps1, 'function Get-SesTipi', '\n}\n')).toContain('Add-Type -TypeDefinition $SES_KAYNAGI -Language CSharp -IgnoreWarnings');
    const kaynak = between(ps1, '$SES_KAYNAGI = @(\n', ') -join "`r`n"');
    for (const l of kaynak.split('\n').slice(1).filter(Boolean)) expect(l, l).toMatch(/^ {2}'[^'$]*',?$/);
    expect(ps1.match(/\$SES_KAYNAGI/g)).toHaveLength(2);
    expect(param).toContain("[ValidatePattern('^[A-Za-z0-9+/=]{0,8000}$')][string]$SesSec");
    // Şubenin adı yalnız duvar kâğıdına yazılır: kontrol karakteri atılır, en çok 40
    expect(ps1).toContain("$Sube = ($Sube -replace '[\\x00-\\x1f\\x7f]', '').Trim()");
  });

  it('soru sormaz, pencere açmaz, izin (UAC) istemez; parola saklamaz, program kaldırmaz, sabitleme ve hızlı başlangıç yok', () => {
    for (const t of ['Read-Host', 'MessageBox', '-Verb RunAs', 'ShowDialog', 'netplwiz', 'AutoAdminLogon', 'DefaultPassword', 'HiberbootEnabled', 'msiexec', 'Uninstall-Package', 'Remove-AppxPackage', 'Taskband', 'syspin']) expect(ps1, t).not.toContain(t);
    // Yönetici değilse makine bölümü atlanır (izin istenmez); SYSTEM'de kullanıcı bölümü atlanır
    expect(ps1).toContain("Write-Output 'ATLANDI makine: yonetici izni gerekir'");
    expect(ps1).toContain("Write-Output 'ATLANDI kullanici: SYSTEM hesabinin kullanici ayari yok'");
    // Silinen dosyalar yalnız modun kendi dosyaları (duvar kâğıdı, kilit ekranı görseli, geçici dosyalar, saklanan değerler)
    const silinen = [...ps1.matchAll(/\[System\.IO\.File\]::Delete\(([^)]+)\)/g)].map((m) => m[1]);
    expect([...new Set(silinen)].sort()).toEqual(['$DuvarKagidi', '$KilitGorseli', '$gecici', '$yol'].sort());
  });

  it('önceki değer yalnız ilk uygulamada saklanır, değiştirmeden önce diske yazılır; ikinci uygulama dosyaya dokunmaz', () => {
    const bolum = between(ps1, 'function Invoke-Bolum', '\n}\n');
    const kosul = bolum.indexOf('if (-not $onceki.ContainsKey($oge)) {');
    const sakla = bolum.indexOf("$onceki[$oge] = [ordered]@{ at = (Get-An); deger = (Get-OncekiDeger $oge) }");
    const yaz = bolum.indexOf('Save-Onceki $oncekiYolu $onceki', sakla);
    const uygula = bolum.indexOf('Set-Oge $oge $onceki[$oge].deger');
    expect(kosul).toBeGreaterThan(0);
    expect(sakla).toBeGreaterThan(kosul);
    expect(yaz).toBeGreaterThan(sakla);
    expect(uygula).toBeGreaterThan(yaz);
    // Geri alınan öğenin saklananı silinir; sonda koşulsuz yazım yok
    expect(bolum).toMatch(/Restore-Oge \$oge \$onceki\[\$oge\]\.deger\n\s+\$onceki\.Remove\(\$oge\)\n\s+Save-Onceki \$oncekiYolu \$onceki/);
    expect(bolum.match(/Save-Onceki /g)).toHaveLength(2);
    // Uygulanamayan öğe ötekileri durdurmaz: her öğe kendi try/catch'inde, durum "uygulanamadi" ya da "geri-alinamadi"
    expect(bolum).toContain("if ($uygula) { $sonuc.durum = 'uygulanamadi' } else { $sonuc.durum = 'geri-alinamadi' }");
    // Hiç uygulanmamış bilgisayarda geri alma bir şey yazmaz
    expect(bolum).toContain("if ($islem -eq 'geri-al' -and $onceki.Count -eq 0 -and -not [System.IO.File]::Exists($durumYolu)) {");
  });

  it('dosyalar: makine veri klasöründe, kullanıcı kendi klasöründe; güç planı sabit kimlikli kopya, geri alınınca silinir', () => {
    expect(ps1).toContain("$MakineOnceki = Join-Path $MakineKlasoru 'onceki.json'");
    expect(ps1).toContain("$KullaniciOnceki = Join-Path $KullaniciKlasoru 'bilgisayar-modu.json'");
    expect(ps1).toContain("$PLAN_ADI = 'AsilPOS Kasa'");
    expect(between(ps1, 'function Set-Guc', '\n}\n')).toContain("Invoke-Powercfg @('/duplicatescheme', $kaynak, $PLAN)");
    const geri = between(ps1, 'function Restore-Guc', '\n}\n');
    expect(geri.indexOf("Invoke-Powercfg @('/setactive', $hedef)")).toBeLessThan(geri.indexOf("Invoke-Powercfg @('/delete', $PLAN)"));
    // Ağ kartı yeniden başlatılmaz (kafede bağlantı o an kopmasın)
    expect(between(ps1, 'function Set-AgGucTasarrufu', '\n}\n')).toContain('Set-NetAdapterPowerManagement -InputObject $pm -NoRestart -ErrorAction Stop');
    // 32 bit PowerShell'de (kurulum dosyasının 32 bit kaldırıcısı) kayıt defteri WOW6432Node'a yönlenir: betik 64 bit
    // PowerShell'de yeniden çalışır, öğeler ondan önce hiç işlenmez (Windows CI, 28 Kas 2026)
    const yonlen = ps1.indexOf('if ([Environment]::Is64BitOperatingSystem -and -not [Environment]::Is64BitProcess) {');
    expect(yonlen).toBeGreaterThan(0);
    expect(yonlen).toBeLessThan(ps1.indexOf('$MAKINE = @('));
    expect(ps1).toContain("$ps64 = Join-Path $env:WINDIR 'Sysnative\\WindowsPowerShell\\v1.0\\powershell.exe'");
    // Duvar kâğıdı bu bilgisayarda çizilir (System.Drawing), dış kaynak yok; renkler DESIGN.md'nin marka rayı ve karosu
    const gorsel = between(ps1, 'function New-AsilPosGorseli', '\n}\n');
    for (const t of ['(Get-Renk 11 100 73)', '(Get-Renk 9 90 66)', '(Get-Renk 7 74 55)', 'Get-Renk 35 135 106 110', '(Get-Renk 251 246 241)', '(Get-Renk 232 200 119)', "$g.DrawString('AsilPOS'"]) expect(gorsel, t).toContain(t);
    expect(ps1).not.toMatch(/https?:\/\//);
  });

  it('duvar kâğıdı ve kilit ekranı güncel Asil Pos işaretini çizer: noktalar, renkler ve karo src/lib/imza.ts ile eş (B-07)', async () => {
    // Tek kaynak imza.ts (ASILPOS_ISARET, ASILPOS_KARO); karonun payı ve köşesi Uzaktan'ın uygulama simgesiyle aynı
    // (scripts/uzaktan-simge.mjs). Betiğin iki sabiti buradan yazılan satırlarla harfi harfine aynı olmalı: imza.ts
    // değişince test düşer, betikteki satırlar aşağıdaki `beklenen` ile yenilenir (ASCII + CRLF)
    const { KOSE, PNG_SIMGELERI } = (await import(/* @vite-ignore */ new URL('scripts/uzaktan-simge.mjs', root).href)) as { KOSE: number; PNG_SIMGELERI: { oran: number }[] };
    const satirlar = [...new Set(ASILPOS_ISARET.map((n) => n[1]))].map((y) =>
      ASILPOS_ISARET.filter((n) => n[1] === y)
        .map(([x, yy, cizgi]) => `${x}, ${yy}, ${cizgi ? 1 : 0}`)
        .join(', '),
    );
    const kenar = Math.round((ASILPOS_KARO.kare / PNG_SIMGELERI[0].oran) * 1e4) / 1e4;
    const beklenen = [
      `$ASILPOS_ISARET = @(\n${satirlar.map((s) => `  ${s}`).join(',\n')}\n)\n`,
      `$ASILPOS_KARO = @{ kare = ${ASILPOS_KARO.kare}; r = ${ASILPOS_KARO.r}; zemin = '${ASILPOS_KARO.zemin}'; nokta = '${ASILPOS_KARO.nokta}'; cizgi = '${ASILPOS_KARO.cizgi}'; kenar = ${kenar}; kose = ${KOSE} }\n`,
    ];
    for (const b of beklenen) expect(ps1, b).toContain(b);
    expect(ps1.match(/^\$ASILPOS_(ISARET|KARO) = /gm)).toHaveLength(2);
    // Sayı dizisi işaretin bütün noktalarını taşır (üçlü: x, y, çizgi)
    expect(satirlar.join(', ').split(', ')).toHaveLength(ASILPOS_ISARET.length * 3);

    // Çizim yalnız bu iki sabitten: karo gece zemini, noktalar açık, çizgi turuncu; nokta merkezi karonun köşesinden
    // (pay + x) birim, yarıçap r birim (karoSvg'nin görünen alanıyla aynı). Eski simge dosyası (kasanın L'Af simgesi,
    // asilpos.ico) okunmaz, resim çizilmez
    const gorsel = between(ps1, 'function New-AsilPosGorseli', '\n}\n');
    for (const t of [
      '$kose = [single]($boy * $ASILPOS_KARO.kose)',
      '(Get-HexRenk $ASILPOS_KARO.zemin)',
      '(Get-HexRenk $ASILPOS_KARO.nokta)',
      '(Get-HexRenk $ASILPOS_KARO.cizgi)',
      '$birim = [double]$boy / $ASILPOS_KARO.kenar',
      '$pay = ($ASILPOS_KARO.kenar - $ASILPOS_KARO.kare) / 2.0',
      '$nr = $ASILPOS_KARO.r * $birim',
      'for ($i = 0; $i -lt $ASILPOS_ISARET.Count; $i += 3) {',
      'if ($ASILPOS_ISARET[$i + 2] -eq 1) { $firca = $cizgiFirca }',
      '$nx = $sx + ($pay + $ASILPOS_ISARET[$i]) * $birim',
      '$ny = $sy + ($pay + $ASILPOS_ISARET[$i + 1]) * $birim',
      '$g.FillEllipse($firca, [single]($nx - $nr), [single]($ny - $nr), [single](2 * $nr), [single](2 * $nr))',
    ]) {
      expect(gorsel, t).toContain(t);
    }
    for (const t of ['DrawImage', 'Get-Simge', 'icon-512', 'asilpos.ico', 'FromStream']) expect(ps1, t).not.toContain(t);
    expect(between(ps1, 'function Get-HexRenk', '\n}\n')).toContain(
      'return Get-Renk ([Convert]::ToInt32($hex.Substring(1, 2), 16)) ([Convert]::ToInt32($hex.Substring(3, 2), 16)) ([Convert]::ToInt32($hex.Substring(5, 2), 16))',
    );
    for (const renk of [ASILPOS_KARO.zemin, ASILPOS_KARO.nokta, ASILPOS_KARO.cizgi]) expect(renk).toMatch(/^#[0-9a-f]{6}$/);
    // İki çağrı da aynı çizimi kullanır: kilit ekranı ve duvar kâğıdı
    expect(ps1).toContain('New-AsilPosGorseli $KilitGorseli $boy[0] $boy[1] $Sube');
    expect(ps1).toContain('New-AsilPosGorseli $DuvarKagidi $boy[0] $boy[1] $Sube');
  });
});

describe('kurulumlar, kaldırıcılar, paket', () => {
  it('kurulum dosyası işareti yalnız ilk kurulumda (program klasörü yokken) ve sunucu açılmadan önce bırakır', () => {
    const nsi = read(`${K}asilpos.nsi`);
    const init = between(nsi, 'Function .onInit', 'FunctionEnd');
    expect(init).toMatch(/StrCpy \$ILK 0\n\s+\$\{IfNot\} \$\{FileExists\} "\$INSTDIR\\\*\.\*"\n\s+StrCpy \$ILK 1/);
    const son = between(nsi, 'Section "-Kisayollar ve sunucu" SecSon', 'SectionEnd');
    const isaret = son.indexOf('FileOpen $9 "$DATA\\bilgisayar-modu\\yeni-kurulum.json" w');
    expect(isaret).toBeGreaterThan(son.indexOf('${If} $ILK == 1'));
    expect(isaret).toBeLessThan(son.indexOf('/Run /TN'));
    expect(nsi.match(/yeni-kurulum\.json/g)).toHaveLength(1);
    // Kaldırıcı önce geri alır, sonra uygulamayı siler
    const kaldir = between(nsi, 'Section "Uninstall"', 'SectionEnd');
    const geri = kaldir.indexOf('kasa-bilgisayari.ps1" -GeriAl -Veri "$DATA"');
    expect(geri).toBeGreaterThan(kaldir.indexOf('/Delete /TN'));
    expect(geri).toBeLessThan(kaldir.indexOf('RMDir /r "$INSTDIR\\app"'));
  });

  it('siteden kurulum da yalnız ilk kurulumda; kaldırıcısı önce geri alır, sessiz kipte sormaz', () => {
    const w = turkcesi(read(`${K}web-kurucu.ps1`));
    const ilk = w.indexOf('$IlkKurulum = -not (Test-Path -LiteralPath $Kur)');
    expect(ilk).toBeGreaterThan(0);
    expect(ilk).toBeLessThan(w.indexOf('if (-not (Test-Path -LiteralPath $Kur)) { New-Item -ItemType Directory -Path $Kur | Out-Null }'));
    const isaret = w.indexOf("'yeni-kurulum.json'");
    expect(isaret).toBeGreaterThan(w.indexOf('if ($IlkKurulum) {'));
    expect(isaret).toBeLessThan(w.indexOf("Adim 'AsilPOS sunucusu başlatılıyor'"));
    expect(w.match(/yeni-kurulum\.json/g)).toHaveLength(1);
    const k = turkcesi(read(`${K}web-kaldir.ps1`));
    expect(k).toContain('param([switch]$Sessiz)');
    const geri = k.indexOf('-File $modBetigi -GeriAl -Veri $veri');
    expect(geri).toBeGreaterThan(k.indexOf("/Delete /TN $gorev /F"));
    expect(geri).toBeLessThan(k.indexOf("foreach ($ad in @('app', 'node'"));
    expect(ps51Problems(k)).toEqual([]);
    // Sessiz kipte soru ve Enter yok; kipsiz eskisi gibi sorar
    expect(k).toMatch(/if \(-not \$Sessiz\) \{\n\s+\$cevap = Read-Host/);
    expect(k).toContain("if (-not $Sessiz) { [void](Read-Host 'Pencereyi kapatmak için Enter tuşuna basın') }");
  });

  it('pakete girer: betik app\\ (CRLF), bekçinin modülü; siteden kurulumun kaldırıcısı kök dosyalarda', async () => {
    const paket = read(`${K}paket.mjs`);
    expect(paket).toContain("['kasa-bilgisayari.ps1', 'kasa-bilgisayari.ps1'],");
    expect(paket).toMatch(/KASA_SCRIPTS = \[[^\]]*'bilgisayar-modu\.mjs'/);
    const { KASA_LAUNCHER, KASA_SCRIPTS } = await load('paket.mjs');
    expect(KASA_LAUNCHER).toContainEqual(['kasa-bilgisayari.ps1', 'kasa-bilgisayari.ps1']);
    expect(KASA_SCRIPTS).toContain('bilgisayar-modu.mjs');
    // paket.mjs app\ betiklerini CRLF yazar
    expect(paket).toContain("for (const [from, to] of KASA_LAUNCHER) writeFileSync(join(appDir, to), readFileSync(join(HERE, from), 'utf8').replace(/\\r?\\n/g, '\\r\\n'));");
    const { shellFiles } = await load('web-kurucu.mjs');
    const kaldirici = (shellFiles() as Record<string, Buffer>)[`${ESKI_URUN_ADI}-Kaldir.ps1`]!.toString('utf8');
    expect(kaldirici).toContain('kasa-bilgisayari.ps1');
  });

  it('kasa bekçisi (sürüm 8) kullanıcı bölümünü dakikada bir denetler; mod kapalı ve hiç uygulanmamışsa betik çalışmaz', async () => {
    const ky = read(`${K}kasa-yazici.ps1`);
    expect(/^[\x00-\x7f]*$/.test(readFileSync(new URL(`${K}kasa-yazici.ps1`, root), 'latin1'))).toBe(true);
    const f = between(ky, 'function Sync-BilgisayarModu', '\n}\n');
    expect(f).toContain("Invoke-RestMethod -UseBasicParsing -TimeoutSec 5 -Uri ($base + '/api/kasa/bilgisayar-modu')");
    expect(f).toContain("if (($m.acik -or $uygulanmis) -and $son -ne ($istek + '/' + $derleme) -and [System.IO.File]::Exists($betik)) {");
    expect(f).toContain("$a += @('-Uygula', '-Bolum', 'Kullanici', '-Ogeler', $liste)");
    expect(f).toContain("$a += @('-GeriAl', '-Bolum', 'Kullanici')");
    expect(f).toContain("-Uri ($base + '/api/kasa/bilgisayar-durumu')");
    expect(f).toContain('if ($p.WaitForExit(120000)) {');
    const bekci = between(ky, 'if ($Bekci) {', 'if ($Ac) {');
    expect(bekci).toContain('if ($tur % 4 -eq 0) { Sync-BilgisayarModu $displayBase }');
    const { WATCHER_VERSION } = await load('kurulum-yenile.mjs');
    expect(WATCHER_VERSION).toBeGreaterThanOrEqual(8);
    // Son açılış yalnız kısayolun yeni açtığı pencereden (öne getirme sayılmaz)
    expect(between(ky, 'function Get-SonAcilis', '\n}\n')).toContain(' ac\\[\\d+\\] acilis: .*; toplam (\\d+) ms$');
  });

  it('Windows CI adımları sırayla: ayrıştırıcı, güncellemede değişmez, uygula, ikinci uygula, geri al, temiz kurulum açar, üstüne kurulum açmaz, iki kaldırıcı geri alır', () => {
    const ci = read(`${K}ci-kurulum.mjs`);
    const order = [
      "step('0b. Windows PowerShell 5.1 ayrıştırıcısı",
      "const dokum0 = ps('bilgisayar-dokum');",
      'kur(ONCEKI_EXE);',
      "step('D7. Güncellemeyle kasa bilgisayarı modu kendiliğinden açılmaz (Marina)",
      "dokumAyni(dokum0, ps('bilgisayar-dokum'), 'güncellemeden sonra');",
      "step('G1. Kasa bilgisayarı modu -Uygula",
      "modBetigi(['-Uygula']);",
      "if (planG1.guid !== ASILPOS_PLANI || planG1.ad !== 'AsilPOS Kasa')",
      "step('G2. İkinci -Uygula saklanan önceki değerleri değiştirmez');",
      "fail('ikinci uygulama saklanan önceki değerleri değiştirdi')",
      "step('G3. -GeriAl:",
      "dokumAyni(dokumG, ps('bilgisayar-dokum'), 'geri almadan sonra');",
      "checkUninstalled('önceki sürümün kaldırıcısı');",
      "const dokumF2 = ps('bilgisayar-dokum');",
      'kur(BU_EXE);',
      "step('F2c. Temiz kurulum kasa bilgisayarı modunu açar",
      "fail('üstüne kurulum yeni kurulum işareti bıraktı')",
      "'kasa bekçisi kullanıcı bölümünü uygulamadı'",
      "checkUninstalled('bu sürümün kaldırıcısı');",
      "dokumAyni(dokumF2, ps('bilgisayar-dokum'), 'kurulum dosyasının kaldırıcısından sonra');",
      "'[kasa bilgisayarı] yeni kurulum işareti yok sayıldı: ayar zaten var'",
      "fail('çalışan kasanın üzerine siteden kurulum yeni kurulum işareti bıraktı')",
      "await yonetim('PUT', '/admin/kasa-bilgisayari', { acik: false })",
      "kaldirici, '-Sessiz']",
      "dokumAyni(dokumF2, ps('bilgisayar-dokum'), 'siteden kurulumun kaldırıcısından sonra');",
    ];
    const at = order.map((t) => ci.indexOf(t));
    expect(at.every((i) => i > 0), JSON.stringify(order.filter((_, i) => at[i]! <= 0))).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Yardımcının işlemleri (ASCII)
    const helper = read(`${K}ci-windows.ps1`);
    for (const t of ["'ayristir' {", '[System.Management.Automation.Language.Parser]::ParseInput($metin, [ref]$tok, [ref]$err)', "'bilgisayar-dokum' {", "'guc-plan' {"]) expect(helper, t).toContain(t);
    expect(/^[\x00-\x7f]*$/.test(readFileSync(new URL(`${K}ci-windows.ps1`, root), 'latin1'))).toBe(true);
  });
});
