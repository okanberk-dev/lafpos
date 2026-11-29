import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AcilisDurumDTO, IlkPersonelOzetiDTO } from '@shared/acilis';
import type { DenemeStatusDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';
import { ASIL, PANEL, pinSifrele, sahteLadmin, sube } from './sahte-ladmin';

/**
 * İlk personel (services/ilk-personel.ts, docs/03-ENTEGRASYON.md §4d): ladmin'de girilen Patron, Müdür ve Barista
 * PIN'leri kasanın açık anahtarıyla şifreli gelir; kasa çözer, denetler, özetler, yalnız özeti saklar ve teslim eder.
 * "Denemeyi bitir"de hesaplara yazılır: üç hesap yeni PIN'le girer, örnek PIN'ler girmez, çakışan kişi atlanır, deneme
 * sırasında elle değiştirilen hesap korunur, son patron kalır, patronun yazdığı yeni PIN öncelikli; denetimde PIN yok.
 */

let h: Harness;
let envFile: string;
let dir: string;
const panel = sahteLadmin({
  subeler: [sube('tuzla', 'Tuzla')],
  personel: [
    { rol: 'patron', ad: 'Ayşe Kaya', pin: '590417' },
    { rol: 'mudur', ad: 'Mehmet Demir', pin: '731942' },
    { rol: 'kasiyer', ad: 'Zeynep Ak', pin: '864203' },
  ],
});
const logs: string[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'asilpos-ilk-personel-'));
  envFile = join(dir, 'ayarlar.env');
  writeFileSync(envFile, '# ayarlar\n');
  h = await startApp({ ASILPOS_AYAR_DOSYASI: envFile }, { branch: null });
  vi.stubGlobal('fetch', panel.fetch);
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map((x) => (typeof x === 'string' ? x : x instanceof Error ? x.message : JSON.stringify(x))).join(' ')));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.ASILPOS_AYAR_DOSYASI;
  h.cleanup();
});

async function mod() {
  const { db, schema, tx } = await import('../server/db/client');
  const { eq } = await import('drizzle-orm');
  const { getSyncState, setSyncState } = await import('../server/lib/settings');
  const { hashPin, toAuthUser } = await import('../server/lib/auth');
  const { Effects } = await import('../server/lib/effects');
  const ilk = await import('../server/services/ilk-personel');
  return { db, schema, tx, eq, getSyncState, setSyncState, hashPin, toAuthUser, Effects, ilk };
}

const KOD = 'Abc123_-'.repeat(4);

describe('kurulum koduyla gelen ilk personel', () => {
  it('yeni kasa kimliğini ve açık anahtarını gönderir; PIN çözülür, yalnız özet saklanır, teslim imzalı gider', async () => {
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    writeFileSync(join(dir, 'kurulum-kodu.json'), JSON.stringify({ adres: PANEL, kod: KOD }));
    const seen: Record<string, unknown>[] = [];
    const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      seen.push(body);
      const anahtar = body.acikAnahtar as string;
      const personel = panel.personel!.map((p) => ({ rol: p.rol, ad: p.ad, pin: pinSifrele(p.pin, anahtar) }));
      panel.sifreli.push(...personel.map((p) => p.pin));
      return new Response(JSON.stringify({ ok: true, sube: { id: 'tuzla', ad: 'Tuzla' }, baglanti: { LAFMALIYET_URL: PANEL, LAFMALIYET_SYNC_SECRET: panel.anahtar }, personel }), { status: 200 });
    }) as typeof fetch;
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl });
    expect(out).toMatchObject({ ok: true, sube: { id: 'tuzla' } });
    expect(seen[0]).toMatchObject({ kod: KOD, kimlik: expect.stringMatching(/^[A-Za-z0-9_-]{8,64}$/), acikAnahtar: expect.stringMatching(/^[A-Za-z0-9+/=]{300,}$/) });
    expect(panel.teslimler).toBe(1);
    const { getSyncState, hashPin } = await mod();
    const p = getSyncState<{ kisi: { rol: string; ad: string; pinHash: string }[] }>('acilis.personel')!;
    expect(p.kisi.map((k) => [k.rol, k.ad])).toEqual([
      ['patron', 'Ayşe Kaya'],
      ['mudur', 'Mehmet Demir'],
      ['kasiyer', 'Zeynep Ak'],
    ]);
    expect(p.kisi.map((k) => k.pinHash)).toEqual(['590417', '731942', '864203'].map(hashPin));
    expect(getSyncState('acilis.teslim')).toBeNull();
    // Kurulum kodu ladmin doğrulaması değildir: "Denemeyi bitir" yine giriş ister
    expect(getSyncState('acilis.dogrulama')).toBeNull();
  });

  it('teslim gidemezse saklanır, açılışta yeni anahtarla bir kez yeniden denenir', async () => {
    const { setSyncState, getSyncState } = await mod();
    const { teslimYinele } = await import('../server/sync/acilis-kasa');
    setSyncState('acilis.teslim', { at: Date.now(), sube: 'tuzla' });
    const { env } = await import('../server/env');
    env.lafmaliyetUrl = PANEL;
    env.lafmaliyetToken = panel.anahtar;
    try {
      expect(await teslimYinele()).toBe(true);
    } finally {
      env.lafmaliyetUrl = '';
      env.lafmaliyetToken = '';
    }
    expect(panel.teslimler).toBe(2);
    expect(getSyncState('acilis.teslim')).toBeNull();
    // Kayıt yoksa istek yok
    const before = panel.calls.length;
    expect(await teslimYinele()).toBeNull();
    expect(panel.calls.length).toBe(before);
  });

  it('kasanın kuralları: örnek PIN, tek rakamın tekrarı, aynı PIN ve çözülemeyen PIN atlanır', async () => {
    const { personeliCoz, kasaAlani } = await import('../server/sync/acilis-kasa');
    const k = (await kasaAlani({ acikAnahtar: true })).acikAnahtar!;
    const r = (await personeliCoz([
      { rol: 'patron', ad: 'A', pin: pinSifrele('1897', k) },
      { rol: 'mudur', ad: 'B', pin: pinSifrele('7777', k) },
      { rol: 'kasiyer', ad: 'C', pin: 'bozuk' },
      { rol: 'kasiyer', ad: 'D', pin: pinSifrele('2580', k) },
    ]))!;
    expect(r.kisi).toEqual([]);
    expect(r.atlanan.map((a) => a.rol)).toEqual(['patron', 'mudur', 'kasiyer']);
    const iki = (await personeliCoz([
      { rol: 'patron', ad: 'A', pin: pinSifrele('2580', k) },
      { rol: 'mudur', ad: 'B', pin: pinSifrele('2580', k) },
    ]))!;
    expect(iki.kisi.map((x) => x.rol)).toEqual(['patron']);
    expect(iki.atlanan[0]).toMatchObject({ rol: 'mudur', neden: 'PIN başka bir kişininkiyle aynı' });
    expect(await personeliCoz(undefined)).toBeNull();
  });
});

describe('uygulama kuralları (işlem geri alınır)', () => {
  class GeriAl extends Error {}
  async function dene(hazirla: (t: unknown) => void, newPin?: string): Promise<{ ozet: IlkPersonelOzetiDTO | null; users: { name: string; role: string; pinHash: string; active: boolean }[] }> {
    const { db, schema, tx, eq, toAuthUser, Effects, ilk } = await mod();
    const patron = db.select().from(schema.users).where(eq(schema.users.role, 'patron')).get()!;
    let out: Awaited<ReturnType<typeof dene>> | null = null;
    try {
      tx((t) => {
        hazirla(t);
        const ozet = ilk.ilkPersoneliUygula(t, toAuthUser(patron), newPin, new Effects());
        out = { ozet, users: t.select().from(schema.users).all() };
        throw new GeriAl();
      });
    } catch (e) {
      if (!(e instanceof GeriAl)) throw e;
    }
    return out!;
  }

  it('deneme sırasında elle değiştirilen hesap korunur; çakışan PIN atlanır, kimde olduğu söylenmez', async () => {
    const { db, schema, eq, hashPin } = await mod();
    const r = await dene((t) => {
      const tt = t as typeof db;
      tt.update(schema.users).set({ pinHash: hashPin('615243') }).where(eq(schema.users.role, 'mudur')).run();
      tt.update(schema.users).set({ pinHash: hashPin('864203') }).where(eq(schema.users.role, 'garson')).run();
    });
    expect(r.ozet!.islenen).toEqual([{ rol: 'patron', ad: 'Ayşe Kaya' }]);
    expect(r.ozet!.atlanan.map((a) => a.rol)).toEqual(['mudur', 'kasiyer']);
    expect(r.ozet!.atlanan.find((a) => a.rol === 'kasiyer')!.neden).not.toMatch(/Garson/);
    expect(r.users.find((u) => u.role === 'mudur')!.pinHash).toBe(hashPin('615243'));
    expect(r.users.find((u) => u.role === 'kasiyer')!.pinHash).toBe(hashPin(PINS.kasa));
  });

  it('patronun yazdığı yeni PIN öncelikli; patron PIN’ini elle değiştirdiyse kasadaki geçer', async () => {
    const yeni = await dene(() => {}, '135790');
    expect(yeni.ozet!.atlanan).toEqual([{ rol: 'patron', ad: 'Ayşe Kaya', neden: 'Yazdığınız yeni PIN geçti' }]);
    expect(yeni.ozet!.islenen.map((k) => k.rol)).toEqual(['mudur', 'kasiyer']);
    const { db, schema, eq, hashPin } = await mod();
    const elle = await dene((t) => (t as typeof db).update(schema.users).set({ pinHash: hashPin('246813') }).where(eq(schema.users.role, 'patron')).run());
    expect(elle.ozet!.atlanan.map((a) => a.rol)).toEqual(['patron']);
    expect(elle.users.find((u) => u.role === 'patron')!.pinHash).toBe(hashPin('246813'));
  });

  it('patronun PIN’i başka hesapta ve yeni PIN yoksa örnek PIN kalamaz: yeni PIN istenir', async () => {
    const { db, schema, eq, hashPin } = await mod();
    await expect(dene((t) => (t as typeof db).update(schema.users).set({ pinHash: hashPin('590417') }).where(eq(schema.users.role, 'garson')).run())).rejects.toMatchObject({ code: 'new_pin_required' });
  });
});

describe('ladmin girişiyle bağlanıp "Denemeyi bitir"', () => {
  it('bağlanınca personel özet olarak iner, teslim edilir; pencere adları gösterir, yeni PIN zorunlu değil', async () => {
    const { ilk, getSyncState } = await mod();
    ilk.personeliSakla(null, []);
    expect((await h.ok<{ adim: string }>('patron', 'GET', '/admin/acilis')).adim).toBe('giris');
    await h.ok('patron', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola });
    const teslimOnce = panel.teslimler;
    const d = await h.ok<Extract<AcilisDurumDTO, { gerekli: true }>>('patron', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' });
    expect(d).toMatchObject({ adim: 'hazir', sube: { id: 'tuzla', ad: 'Tuzla' } });
    expect(d.ilkPersonel).toEqual([
      { rol: 'patron', ad: 'Ayşe Kaya' },
      { rol: 'mudur', ad: 'Mehmet Demir' },
      { rol: 'kasiyer', ad: 'Zeynep Ak' },
    ]);
    expect(panel.teslimler).toBe(teslimOnce + 1);
    const bagla = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/bagla').at(-1)!;
    expect((bagla.body!.kasa as { acikAnahtar?: string }).acikAnahtar).toBeTruthy();
    expect(getSyncState<{ kisi: unknown[] }>('acilis.personel')!.kisi).toHaveLength(3);
    const st = await h.ok<DenemeStatusDTO>('patron', 'GET', '/admin/deneme');
    expect(st.mustChangeOwnPin).toBe(false);
    expect(st.ilkPersonel).toHaveLength(3);
  });

  it('bitince üç hesap yeni PIN’le girer, örnek PIN’ler girmez, son patron kalır; denetimde PIN yok', async () => {
    const r = await h.ok<{ already: boolean; ilkPersonel: IlkPersonelOzetiDTO; closedUsers: string[] }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron });
    expect(r.already).toBe(false);
    expect(r.ilkPersonel.islenen.map((k) => k.ad)).toEqual(['Ayşe Kaya', 'Mehmet Demir', 'Zeynep Ak']);
    expect(r.ilkPersonel.atlanan).toEqual([]);
    expect(r.closedUsers.sort()).toEqual(['Bar ekranı', 'Garson']);
    for (const [pin, role, name] of [
      ['590417', 'patron', 'Ayşe Kaya'],
      ['731942', 'mudur', 'Mehmet Demir'],
      ['864203', 'kasiyer', 'Zeynep Ak'],
    ] as const) {
      const login = await h.call<{ me: { role: string; name: string } }>('', 'POST', '/auth/login', { pin });
      expect(login.status, pin).toBe(200);
      expect(login.json.me).toMatchObject({ role, name });
    }
    for (const pin of ['1897', '2468', '1111', '2222', '3333']) expect((await h.call('', 'POST', '/auth/login', { pin })).status, pin).not.toBe(200);
    const { db, schema, getSyncState, hashPin } = await mod();
    expect(db.select().from(schema.users).all().filter((u) => u.role === 'patron' && u.active)).toHaveLength(1);
    expect(getSyncState('acilis.personel')).toBeNull();
    const audit = db.select().from(schema.auditLog).all();
    const satir = audit.find((a) => a.action === 'personel.ilk')!;
    expect(satir.message).toBe("Asil yönetim panelinden ilk personel işlendi: Patron (Ayşe Kaya), Müdür (Mehmet Demir), Barista (Zeynep Ak)");
    expect(audit.find((a) => a.action === 'deneme.bitir')!.message).toContain("şube Tuzla Yönetim konsolundan doğrulandı");
    const dump = [JSON.stringify(audit), JSON.stringify(db.select().from(schema.syncState).all()), readFileSync(envFile, 'utf8'), logs.join('\n')].join('\n');
    for (const pin of ['590417', '731942', '864203']) {
      expect(dump, pin).not.toMatch(new RegExp(`(^|[^0-9a-fA-F])${pin}([^0-9a-fA-F]|$)`));
      expect(JSON.stringify(audit), pin).not.toContain(hashPin(pin));
    }
    expect(panel.sifreli.length).toBeGreaterThanOrEqual(6);
    for (const s of panel.sifreli) expect(dump).not.toContain(s);
  });
});
