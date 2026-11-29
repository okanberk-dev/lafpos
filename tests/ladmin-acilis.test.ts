import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { KURULU_NEDEN, type AcilisDurumDTO, type AcilisSubeDTO } from '@shared/acilis';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';
import { ASIL, PANEL, sahteLadmin, type SahtePanel, sube } from './sahte-ladmin';

/**
 * Kasa açılışı: ladmin girişi ve şube seçimi (server/sync/ladmin-acilis.ts, docs/03-ENTEGRASYON.md §4d). Yeni kasa
 * (deneme modu, şubesiz) sahte panelle: kapı, eski panel, giriş hataları, iki adımlı, şube listesi, kurulu şube,
 * belirtecin süresi ve oturumu, internet yokken sonraya bırakma ve şerit, canlıdan sonra bağlama, Şube kimliği kilidi;
 * parola, belirteç ve PIN hiçbir kayda düşmez.
 */

let h: Harness;
let panel: SahtePanel;
let envFile: string;
const logs: string[] = [];
const NEW_PIN = '482915';

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'asilpos-acilis-'));
  envFile = join(dir, 'ayarlar.env');
  writeFileSync(envFile, '# ayarlar\n');
  h = await startApp({ ASILPOS_AYAR_DOSYASI: envFile }, { branch: null });
  panel = sahteLadmin();
  vi.stubGlobal('fetch', panel.fetch);
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')));
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.ASILPOS_AYAR_DOSYASI;
  h.cleanup();
});

async function mod() {
  const { db, schema } = await import('../server/db/client');
  const { getSettings, getSyncState } = await import('../server/lib/settings');
  const acilis = await import('../server/sync/ladmin-acilis');
  return { db, schema, getSettings, getSyncState, acilis };
}
const unut = async () => (await mod()).acilis.acilisBelleginiSil();
const yollar = () => panel.calls.map((c) => c.path);
type Acik = Extract<AcilisDurumDTO, { gerekli: true }>;
const giris = (extra: Record<string, unknown> = {}) => h.call<Acik & { error?: string; code?: string; ikiAdim?: boolean }>('patron', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola, ...extra });

describe('kapı', () => {
  it('yalnız patron; yetkisiz istek panele gitmez', async () => {
    expect((await h.call('mudur', 'GET', '/admin/acilis')).status).toBe(403);
    expect((await h.call('kasa', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola })).status).toBe(403);
    expect(panel.calls).toHaveLength(0);
  });

  it('tarayıcı demosu: akış atlanır, dışarı istek gitmez', async () => {
    const g = globalThis as { document?: unknown };
    g.document = {};
    try {
      expect(await h.ok('patron', 'GET', '/admin/acilis')).toEqual({ gerekli: false });
      expect(await h.ok('patron', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola })).toEqual({ gerekli: false });
      expect((await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap')).integrations.acilisBekliyor).toBeUndefined();
    } finally {
      delete g.document;
    }
    expect(panel.calls).toHaveLength(0);
  });

  it('eski panel (panelin JSON’u olmayan 404): yeni akış yok, "Denemeyi bitir" ladmin istemez', async () => {
    panel.mod = 'eski';
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toEqual({ gerekli: false });
    // Yalnız bir yoklama: yerleşik adresin giriş ucu, boş gövdeyle
    expect(panel.calls).toHaveLength(1);
    expect(panel.calls[0]).toMatchObject({ path: '/api/asilpos/acilis/giris', body: {} });
    expect((await mod()).acilis.ladminGerekli()).toBe(false);
    // Yoklamanın sonucu bellekte: aynı pencere bir daha sormaz
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toEqual({ gerekli: false });
    expect(panel.calls).toHaveLength(1);
  });

  it('yeni panel: giriş adımı; "Denemeyi bitir" önce ladmin ister, hiçbir şey silinmez', async () => {
    panel.mod = 'yeni';
    await unut();
    const d = await h.ok<Acik>('patron', 'GET', '/admin/acilis');
    expect(d).toMatchObject({ gerekli: true, adim: 'giris', adres: PANEL, ertelenebilir: false, agHatasi: null, subeler: null, canli: false });
    const r = await h.call<{ code: string; ertelenebilir: boolean }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: NEW_PIN });
    expect(r.status).toBe(409);
    expect(r.json).toMatchObject({ code: 'ladmin_gerekli', ertelenebilir: false });
    const { getSettings } = await mod();
    expect(getSettings()).toMatchObject({ liveSince: null, demoMode: true });
  });
});

describe('giriş', () => {
  it('yanlış parola, asıl olmayan yönetici, kilit, IP sınırı, iki adımlı kurulmamış, panel hatası: okunur cümle, 401 yok', async () => {
    const yanlis = await giris({ parola: 'yanlis-parola' });
    expect(yanlis).toMatchObject({ status: 422, json: { code: 'ladmin_hatali', error: 'E-posta ya da parola hatalı' } });
    const baska = await giris({ eposta: 'yonetici@laffogato.net', parola: 'Baska-Parola-456!' });
    expect(baska).toMatchObject({ status: 403, json: { code: 'ladmin_asil_degil' } });
    expect(baska.json.error).toContain('Kasayı yalnız asıl yönetici açar');
    panel.girisYaniti = { status: 429, body: { ok: false, error: 'kilitli', mesaj: 'Çok fazla hatalı deneme. 15 dakika sonra yeniden deneyin.' } };
    const kilit = await giris();
    expect(kilit).toMatchObject({ status: 429, json: { code: 'ladmin_kilitli' } });
    expect(kilit.json.error).toContain('15 dakika');
    panel.girisYaniti = { status: 429, body: { ok: false, error: 'cok_deneme', mesaj: 'Çok fazla deneme' } };
    expect(await giris()).toMatchObject({ status: 429, json: { code: 'ladmin_cok_deneme' } });
    panel.girisYaniti = { status: 403, body: { ok: false, error: 'iki_adim_kurulmali', mesaj: 'önce ladmin › Hesabım' } };
    const kurulmali = await giris();
    expect(kurulmali).toMatchObject({ status: 403, json: { code: 'ladmin_iki_adim_kurulmali' } });
    // Kasanın cümlesi adres ya da panelin iç adını yazmaz: kişiyi Yönetim konsoluna yönlendirir
    expect(kurulmali.json.error).toContain('Yönetim konsolu');
    panel.girisYaniti = { status: 500, body: { ok: false, error: 'sunucu', mesaj: 'ladmin şu an yanıt veremedi' } };
    expect(await giris()).toMatchObject({ status: 502, json: { code: 'ladmin_sunucu' } });
    panel.girisYaniti = undefined;
    // Kasanın oturumu düşmez: hiçbir yanıt 401 değil
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ gerekli: true });
  });

  it('istek: kasa kimliği ve sürüm; açık anahtar girişte gitmez; anahtarsız kasa imzalamaz', async () => {
    const c = panel.calls.filter((x) => x.path === '/api/asilpos/acilis/giris' && x.body?.eposta).at(-1)!;
    const kasa = c.body!.kasa as { kimlik: string; surum?: string; acikAnahtar?: string };
    expect(kasa.kimlik).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(kasa.acikAnahtar).toBeUndefined();
    expect(c.headers['x-laf-signature']).toBeUndefined();
    // Kimlik kalıcı: sync_state'te bir kez üretilir
    const { getSyncState } = await mod();
    expect(getSyncState('kasa.kimlik')).toBe(kasa.kimlik);
  });

  it('iki adımlı: kod sorulur, yanlış kod okunur hata, doğru kodla şubeler gelir; belirteç kasaya dönmez', async () => {
    panel.hesaplar[0]!.kod = '123456';
    const ilk = await giris();
    expect(ilk).toMatchObject({ status: 200, json: { ikiAdim: true } });
    const yanlis = await giris({ kod: '000000' });
    expect(yanlis).toMatchObject({ status: 422, json: { code: 'ladmin_kod_hatali', ikiAdim: true } });
    const ok = await giris({ kod: '123456' });
    expect(ok.status).toBe(200);
    expect(ok.json).toMatchObject({ gerekli: true, adim: 'sube', kisi: ASIL.ad });
    for (const t of panel.verilen) expect(JSON.stringify(ok.json)).not.toContain(t);
    // Pencere yeniden açılınca şube adımından sürer (belirteç bu oturumun belleğinde)
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ adim: 'sube' });
    delete panel.hesaplar[0]!.kod;
  });

  it('belirteç kasa oturumuna bağlı: aynı patronun başka oturumu giriş adımında', async () => {
    await h.login('patron2', PINS.patron);
    expect(await h.ok('patron2', 'GET', '/admin/acilis')).toMatchObject({ adim: 'giris' });
    expect((await h.call('patron2', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' })).json).toMatchObject({ code: 'ladmin_oturum_doldu' });
  });

  it('belirteç 15 dakika: süresi geçince bağlama panele gitmez, giriş istenir', async () => {
    expect((await giris()).json).toMatchObject({ adim: 'sube' });
    const before = panel.calls.length;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1000);
    try {
      const r = await h.call<{ code: string }>('patron', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' });
      expect(r).toMatchObject({ status: 409, json: { code: 'ladmin_oturum_doldu' } });
      expect(panel.calls.length).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('panel belirteci kabul etmezse (oturum doldu) girişe dönülür', async () => {
    expect((await giris()).json).toMatchObject({ adim: 'sube' });
    panel.belirtecler.clear();
    expect((await h.call('patron', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' })).json).toMatchObject({ code: 'ladmin_oturum_doldu' });
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ adim: 'giris' });
  });
});

describe('şube listesi', () => {
  it('hiç boş şube yok: kurulu şubeler gri, nedeni Yönetim konsolu; seçilemeyen şube panele gitmez', async () => {
    panel.subeler = [sube('marina', 'Marina', true), sube('kadikoy', 'Kadıköy', true)];
    const r = await giris();
    expect(r.json.subeler!.every((s) => !s.secilebilir && s.neden === KURULU_NEDEN && s.durum === 'kurulu')).toBe(true);
    expect(r.json.subeler![0]).toMatchObject({ id: 'marina', sonGun: '2026-11-27' });
    const before = panel.calls.length;
    expect(await h.call('patron', 'POST', '/admin/acilis/bagla', { sube: 'marina' })).toMatchObject({ status: 409, json: { code: 'sube_secilemez' } });
    expect(panel.calls.length).toBe(before);
  });

  it('tek seçilebilir şube; bu kasanın şubesi varsa yalnız o seçilebilir', async () => {
    panel.subeler = [sube('tuzla', 'Tuzla'), sube('marina', 'Marina', true)];
    expect((await giris()).json.subeler!.filter((s) => s.secilebilir).map((s) => s.id)).toEqual(['tuzla']);
    panel.subeler = [sube('tuzla', 'Tuzla', false, { buKasa: true }), sube('kadikoy', 'Kadıköy')];
    const list = (await giris()).json.subeler!;
    expect(list.find((s) => s.id === 'kadikoy')).toMatchObject({ secilebilir: false, neden: 'Bu kasa Tuzla şubesine bağlı' });
    expect(list.find((s) => s.id === 'tuzla')).toMatchObject({ secilebilir: true, buKasa: true });
  });

  it('şube arada kuruldu: 409, satır griye döner, "devral" gitmez, kasa bağlanmaz', async () => {
    panel.subeler = [sube('tuzla', 'Tuzla'), sube('kadikoy', 'Kadıköy')];
    await giris();
    panel.subeler[0] = sube('tuzla', 'Tuzla', true);
    const r = await h.call<{ code: string; error: string; subeler: AcilisSubeDTO[] }>('patron', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('ladmin_zaten_kurulu');
    expect(r.json.error).toContain('Yönetim konsolunda Kasayı serbest bırak');
    expect(r.json.subeler.find((s) => s.id === 'tuzla')).toMatchObject({ secilebilir: false, durum: 'kurulu', neden: KURULU_NEDEN, sonGun: '2026-11-27' });
    const bagla = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/bagla').at(-1)!;
    expect(Object.keys(bagla.body!).sort()).toEqual(['belirtec', 'kasa', 'sube']);
    const { getSettings, getSyncState } = await mod();
    expect(getSettings().branchId).toBeNull();
    expect(getSyncState('acilis.dogrulama')).toBeNull();
    // Liste bellekte de güncel: pencere yeniden açılınca satır gri
    expect((await h.ok<Acik>('patron', 'GET', '/admin/acilis')).subeler!.find((s) => s.id === 'tuzla')!.secilebilir).toBe(false);
  });

  it('hazırlanmamış şube: okunur neden, satır gri', async () => {
    panel.baglaYaniti = { status: 409, body: { ok: false, error: 'sube_hazir_degil', mesaj: 'ladmin › Ayarlar › Şube ekleme › Bilgisayara kur' } };
    const r = await h.call<{ code: string; subeler: AcilisSubeDTO[] }>('patron', 'POST', '/admin/acilis/bagla', { sube: 'kadikoy' });
    expect(r).toMatchObject({ status: 409, json: { code: 'ladmin_sube_secilemez' } });
    expect(r.json.subeler.find((s) => s.id === 'kadikoy')!.neden).toContain('Bilgisayara kur');
    panel.baglaYaniti = undefined;
  });
});

describe('internet yokken sonraya bırakma, şerit ve canlıdan sonra bağlama', () => {
  it('ağ hatası yokken sonraya bırakılamaz', async () => {
    await unut();
    expect((await h.call('patron', 'POST', '/admin/acilis/ertele')).json).toMatchObject({ code: 'ertele_olmaz' });
  });

  it('panele ulaşılamıyor: giriş adımı ağ hatasıyla, "Denemeyi bitir" sonraya bırakmayı söyler', async () => {
    panel.mod = 'ag';
    const d = await h.ok<Acik>('patron', 'GET', '/admin/acilis');
    expect(d).toMatchObject({ gerekli: true, adim: 'giris', ertelenebilir: true });
    expect(d.agHatasi).toContain('internet');
    expect(await giris()).toMatchObject({ status: 503, json: { code: 'ladmin_ulasilamadi', ertelenebilir: true } });
    expect((await h.call('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: NEW_PIN })).json).toMatchObject({ code: 'ladmin_gerekli', ertelenebilir: true });
  });

  it('sonraya bırakınca açılış engellenmez; gerçek kullanımda şerit kalır', async () => {
    expect(await h.ok('patron', 'POST', '/admin/acilis/ertele')).toMatchObject({ adim: 'bekliyor' });
    const r = await h.ok<{ already: boolean }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: NEW_PIN });
    expect(r.already).toBe(false);
    await h.login('patron', NEW_PIN);
    const { db, schema, getSettings } = await mod();
    expect(getSettings().liveSince).not.toBeNull();
    const audit = db.select().from(schema.auditLog).all().find((a) => a.action === 'deneme.bitir')!;
    expect(audit.message).toContain('Yönetim konsolu doğrulaması bekliyor');
    const boot = await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap');
    expect(boot.integrations.acilisBekliyor).toBe(true);
    // İnternet hâlâ yok: pencere girişi gösterir (canlı kasa), sonraya bırakılmış kayıt durur
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ gerekli: true, adim: 'bekliyor', canli: true });
  });

  it('sonraya bırakılan doğrulama ilk gerçek günden sonra da hatırlatılır: şerit ve bağlama yolu kalır', async () => {
    // Bağlanmadan gerçek gün kapatan kasa şubesiz ve hatırlatmasız kalmasın (bu kaydı yalnız yeni akış yazar)
    const { db, schema } = await mod();
    const { eq } = await import('drizzle-orm');
    const { yeniKasa } = await import('../server/sync/acilis-kasa');
    const GUN = 'acilis-gercek-gun';
    const dun = Date.now() - 24 * 60 * 60_000;
    db.insert(schema.businessDays).values({ id: GUN, date: '2026-11-20', zNo: 9001, openedAt: dun, closedAt: dun + 60_000, trainingDay: false }).run();
    try {
      expect(yeniKasa()).toBe(true);
      expect((await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap')).integrations.acilisBekliyor).toBe(true);
      expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ gerekli: true, adim: 'bekliyor', canli: true });
    } finally {
      db.delete(schema.businessDays).where(eq(schema.businessDays.id, GUN)).run();
    }
  });

  it('internet gelince bağlanır: şube, bağlantılar yazılır, şerit kalkar; canlı kasaya ilk personel inmez', async () => {
    panel.mod = 'yeni';
    panel.subeler = [sube('tuzla', 'Tuzla'), sube('marina', 'Marina', true)];
    panel.personel = [{ rol: 'patron', ad: 'Ayşe Kaya', pin: '590417' }];
    // Kasa bir şubenin anahtarını taşıyorsa giriş ve bağlama imzalı gider (panel "bu kasa" diyebilir)
    const { env } = await import('../server/env');
    env.lafmaliyetToken = 'e'.repeat(40);
    try {
      expect(await h.ok('patron', 'GET', '/admin/acilis')).toMatchObject({ adim: 'bekliyor' });
      expect((await giris()).json).toMatchObject({ adim: 'sube' });
      expect(panel.calls.at(-1)!.headers['x-laf-signature']).toMatch(/^v1=[0-9a-f]{64}$/);
      const d = await h.ok<Acik>('patron', 'POST', '/admin/acilis/bagla', { sube: 'tuzla' });
      expect(d).toMatchObject({ gerekli: true, adim: 'hazir', sube: { id: 'tuzla', ad: 'Tuzla' }, kisi: ASIL.ad, canli: true });
    } finally {
      env.lafmaliyetToken = '';
    }
    const bagla = panel.calls.filter((c) => c.path === '/api/asilpos/acilis/bagla').at(-1)!;
    expect((bagla.body!.kasa as { acikAnahtar?: string }).acikAnahtar).toBeUndefined();
    expect(panel.teslimler).toBe(0);
    const { getSettings, getSyncState } = await mod();
    expect(getSettings().branchId).toBe('tuzla');
    expect(getSyncState('acilis.dogrulama')).toMatchObject({ sube: { id: 'tuzla', ad: 'Tuzla' }, kisi: ASIL.ad });
    expect(getSyncState('acilis.personel')).toBeNull();
    const text = readFileSync(envFile, 'utf8');
    expect(text).toContain(`LAFMALIYET_SYNC_SECRET=${panel.anahtar}`);
    expect(text).toContain(`LAFMALIYET_URL=${PANEL}`);
    const boot = await h.ok<BootstrapDTO>('patron', 'GET', '/bootstrap');
    expect(boot.integrations.acilisBekliyor).toBeUndefined();
    // Kapı kapandı: canlı ve doğrulanmış kasada uçlar bugünkü gibi, ağa çıkmaz
    const before = panel.calls.length;
    expect(await h.ok('patron', 'GET', '/admin/acilis')).toEqual({ gerekli: false });
    expect(await h.ok('patron', 'POST', '/admin/acilis/giris', { eposta: ASIL.eposta, parola: ASIL.parola })).toEqual({ gerekli: false });
    expect(panel.calls.length).toBe(before);
  });

  it('ladmin’le bağlanan kasada Şube kimliği elle değişmez; aynı değeri göndermek serbest', async () => {
    const r = await h.call<{ code: string; error: string }>('patron', 'PUT', '/admin/settings', { branchId: 'kadikoy' });
    expect(r).toMatchObject({ status: 409, json: { code: 'branch_managed' } });
    expect(r.json.error).toContain('Değiştirmek için Yönetim konsolu');
    expect((await h.call('patron', 'PUT', '/admin/settings', { branchId: 'tuzla' })).status).toBe(200);
    expect(await h.ok('patron', 'GET', '/admin/settings/branch-lock')).toMatchObject({ ladmin: { sube: { id: 'tuzla', ad: 'Tuzla' } } });
  });
});

describe('parola, belirteç ve PIN hiçbir kayda düşmez', () => {
  it('denetim kaydı, sync_state, ayarlar, ayarlar dosyası ve günlük temiz', async () => {
    const { db, schema } = await mod();
    const sirlar = [ASIL.parola, 'Baska-Parola-456!', 'yanlis-parola', ...panel.verilen];
    // Rakamlı sırlar (iki adımlı kod, PIN) tek başına aranır: zaman damgasının ya da özetin içindeki rakamlar sayılmaz
    const rakamli = ['123456', '000000', '590417'];
    const dump = [
      JSON.stringify(db.select().from(schema.auditLog).all()),
      JSON.stringify(db.select().from(schema.syncState).all()),
      JSON.stringify(db.select().from(schema.settings).all()),
      readFileSync(envFile, 'utf8'),
      logs.join('\n'),
    ].join('\n');
    expect(panel.verilen.length).toBeGreaterThan(2);
    for (const s of sirlar) expect(dump, s.slice(0, 6)).not.toContain(s);
    for (const n of rakamli) expect(dump, n).not.toMatch(new RegExp(`(^|[^0-9a-fA-F])${n}([^0-9a-fA-F]|$)`));
  });
});
