import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import type { DisplayConfigDTO } from '@shared/types';
import { type Harness, startApp } from './harness';
import { turkceKaynak } from './turkce-kaynak';

/**
 * Müşteri ekranının özelleştirmesi (Yönetim › Müşteri ekranı): ayar sunucuda, ekran oturumsuz okur; yalnız ayar yetkisi
 * yazar, metin ve adres sınırlı, değişiklik denetim kaydına düşer.
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

const full = (over: Partial<DisplayConfigDTO> = {}) => ({
  theme: 'yesil',
  welcomeTitle: 'Hoş geldiniz',
  welcomeSubtitle: 'Drink it. Eat the cup.',
  thanksTitle: 'Afiyet olsun',
  messages: ['Happy hour 15:00-17:00', 'Uygulamada her 6 kahveye 1 hediye'],
  qrUrl: 'https://laffogato.net/uygulama',
  qrLabel: 'Uygulamayı indirin',
  showClock: false,
  showOptions: true,
  ...over,
});

describe('müşteri ekranı ayarı', () => {
  it('ekran oturumsuz okur: varsayılan açık tema, sitenin sloganı, işletme adı', async () => {
    const c = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect(c.theme).toBe('porselen');
    expect(c.welcomeTitle).toBe('Hoş geldiniz');
    expect(c.welcomeSubtitle).toBe('Drink it. Eat the cup.');
    expect(c.messages).toEqual([]);
    expect(c.qrUrl).toBe('');
    expect(c.businessName).toBe("L'Affogato");
  });

  it('patron değiştirir, ekran yeni görünümü okur; bootstrap ayarlarında da gelir', async () => {
    await h.ok('patron', 'PUT', '/admin/settings', { customerDisplay: full() });
    const c = await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config');
    expect(c.theme).toBe('yesil');
    expect(c.messages).toHaveLength(2);
    expect(c.qrUrl).toBe('https://laffogato.net/uygulama');
    expect(c.showClock).toBe(false);
    const boot = await h.ok<{ settings: { customerDisplay: DisplayConfigDTO } }>('kasa', 'GET', '/bootstrap');
    expect(boot.settings.customerDisplay.thanksTitle).toBe('Afiyet olsun');
    const audit = await h.ok<{ action: string; message: string }[]>('patron', 'GET', '/admin/audit?limit=20');
    // Denetim kaydı ayarın Türkçe adıyla (kod adıyla değil)
    expect(audit.some((a) => a.action === 'settings.update' && a.message.includes('Müşteri ekranı'))).toBe(true);
    expect(audit.some((a) => a.message.includes('customerDisplay'))).toBe(false);
  });

  it('yalnız ayar yetkisi yazar (kasiyer ve garson yazamaz)', async () => {
    expect((await h.call('kasa', 'PUT', '/admin/settings', { customerDisplay: full({ theme: 'porselen' }) })).status).toBe(403);
    expect((await h.call('garson', 'PUT', '/admin/settings', { customerDisplay: full({ theme: 'porselen' }) })).status).toBe(403);
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).theme).toBe('yesil');
  });

  it('tema, metin uzunluğu, duyuru sayısı ve adres denetlenir', async () => {
    const bad = async (over: Record<string, unknown>) => (await h.call('patron', 'PUT', '/admin/settings', { customerDisplay: { ...full(), ...over } })).status;
    expect(await bad({ theme: 'mor' })).toBe(422);
    expect(await bad({ welcomeTitle: 'x'.repeat(61) })).toBe(422);
    expect(await bad({ messages: Array.from({ length: 7 }, (_, i) => `Duyuru ${i}`) })).toBe(422);
    expect(await bad({ messages: [''] })).toBe(422);
    expect(await bad({ qrUrl: 'javascript:alert(1)' })).toBe(422);
    expect(await bad({ qrUrl: 'laffogato.net' })).toBe(422);
    // Boş adres karekodu kaldırır
    await h.ok('patron', 'PUT', '/admin/settings', { customerDisplay: full({ qrUrl: '' }) });
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).qrUrl).toBe('');
  });
});

describe('mağazada kafenin sloganı gösterilmez (M-K3): bir kerelik boşaltma', () => {
  const SLOGAN = 'Drink it. Eat the cup.';
  const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }] }, ozellikler: ['barkod'] };
  const hazirla = async (altYazi: string, profil: unknown) => {
    const s = await import('../server/lib/settings');
    s.setSyncState('ayar-guncellemeleri', (s.getSyncState<string[]>('ayar-guncellemeleri') ?? []).filter((x) => x !== 'magaza-slogani'));
    s.updateSettings({ customerDisplay: { ...s.getSettings().customerDisplay, welcomeTitle: 'Karibu', welcomeSubtitle: altYazi } });
    s.setSyncState('panel.profil', profil ? { uygulanan: profil, bekleyen: null, at: 1 } : {});
    return s;
  };
  const kayitlar = async () => (await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=50')).filter((a) => a.message.includes('alt yazısı boşaltıldı')).length;
  afterAll(async () => {
    (await import('../server/lib/settings')).setSyncState('panel.profil', {});
  });

  it('kurulu mağazada varsayılan slogan boşalır, öteki metinler kalır; denetime yazılır; ikinci açılışta sonradan yazılana dokunulmaz', async () => {
    const s = await hazirla(SLOGAN, MAGAZA);
    const once = await kayitlar();
    s.upgradeStoredSettings();
    expect(s.getSettings().customerDisplay).toMatchObject({ welcomeTitle: 'Karibu', welcomeSubtitle: '' });
    expect((await h.ok<DisplayConfigDTO>('', 'GET', '/public/display-config')).welcomeSubtitle).toBe('');
    expect(await kayitlar()).toBe(once + 1);
    // Denetim kaydı da sloganı yazmaz (K4); bu kuraldan önce yazılmış kayıt gösterilirken sadeleşir, satırı değişmez
    const { db, schema } = await import('../server/db/client');
    const eski = `Müşteri ekranının alt yazısı boşaltıldı (mağazada kafenin sloganı "${SLOGAN}" gösterilmez)`;
    db.insert(schema.auditLog).values({ at: Date.now(), action: 'settings.update', entity: 'settings', entityId: 'customerDisplay', message: eski, data: { from: SLOGAN, to: '' } }).run();
    const denetim = await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=50');
    expect(denetim.filter((a) => a.message === 'Müşteri ekranının alt yazısı boşaltıldı (hazır metin mağazada gösterilmez)')).toHaveLength(once + 2);
    expect(JSON.stringify(denetim)).not.toMatch(/eat the cup/i);
    expect(db.select().from(schema.auditLog).all().filter((a) => a.message === eski)).toHaveLength(1);
    db.delete(schema.auditLog).where((await import('drizzle-orm')).eq(schema.auditLog.message, eski)).run();
    // Sonradan yazılan kayıt silinmez (işlem bir kez), ama kafenin sloganı mağazanın ekranında yine görünmez (0.97.0)
    s.updateSettings({ customerDisplay: { ...s.getSettings().customerDisplay, welcomeSubtitle: SLOGAN } });
    s.upgradeStoredSettings();
    expect(s.getLocalSettings().customerDisplay.welcomeSubtitle).toBe(SLOGAN);
    expect(s.getSettings().customerDisplay.welcomeSubtitle).toBe('');
    expect(await kayitlar()).toBe(once + 1);
  });

  it('aynı açılışta başka bir düzeltmenin yazdığı işaret silinmez', async () => {
    const s = await hazirla(SLOGAN, MAGAZA);
    const { db } = await import('../server/db/client');
    const { sql } = await import('drizzle-orm');
    // Sloganı boşaltan yazımla aynı anda başka bir düzeltme kendi işaretini yazar
    db.run(sql.raw(`CREATE TRIGGER deneme_isareti AFTER UPDATE ON settings WHEN NEW.key = 'customerDisplay' BEGIN UPDATE sync_state SET value = json_insert(value, '$[#]', 'baska-duzeltme') WHERE key = 'ayar-guncellemeleri'; END`));
    try {
      s.upgradeStoredSettings();
    } finally {
      db.run(sql.raw('DROP TRIGGER deneme_isareti'));
    }
    const isaretler = s.getSyncState<string[]>('ayar-guncellemeleri')!;
    expect(isaretler).toEqual(expect.arrayContaining(['baska-duzeltme', 'magaza-slogani']));
    expect(new Set(isaretler).size).toBe(isaretler.length);
    s.setSyncState('ayar-guncellemeleri', isaretler.filter((x) => x !== 'baska-duzeltme'));
  });

  it('mağazada değiştirilmiş metne dokunulmaz; kafede (profilsiz, Türkiye) hiçbir şey yazılmaz, iş mağaza olunca yapılır', async () => {
    const s = await hazirla('Home of good linen', MAGAZA);
    const once = await kayitlar();
    s.upgradeStoredSettings();
    expect(s.getSettings().customerDisplay.welcomeSubtitle).toBe('Home of good linen');
    await hazirla(SLOGAN, null);
    const isaret = s.getSyncState<string[]>('ayar-guncellemeleri');
    s.upgradeStoredSettings();
    expect(s.getSettings().customerDisplay.welcomeSubtitle).toBe(SLOGAN);
    expect(s.getSyncState<string[]>('ayar-guncellemeleri')).toEqual(isaret);
    expect(await kayitlar()).toBe(once);
  });
});

// İnceleme bulguları: Ayarlar'ın kaydı müşteri ekranını geri alıyordu, uzun karekod adresi sayfayı düşürüyordu
describe('müşteri ekranı ayarının ekranları', () => {
  const src = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8');

  it("Yönetim › Ayarlar'ın kaydı açılıştaki müşteri ekranı kopyasını geri yazmaz", () => {
    const settings = src('src/pages/admin/SettingsAdmin.tsx');
    expect(settings).toMatch(/k !== 'customerDisplay'/);
    expect(settings).toMatch(/comparable = \(x: Settings\) => JSON\.stringify\(\{ \.\.\.x, serviceMode: null, customerDisplay: null \}\)/);
  });

  it('karekod adresi sunucunun sınırında (300, kesmeden hatayla); sığmayan içerik çizimi düşürmez', () => {
    expect(src('server/routes/admin.ts')).toMatch(/qrUrl: z\.union\(\[z\.literal\(''\), z\.string\(\)\.trim\(\)\.max\(300\)/);
    // Uzun adres kesilmez (kesilen bağlantı geçerli görünür ama bozuktur): hata gösterilir, önizleme çizmez
    const page = turkceKaynak('src/pages/admin/DisplayAdmin.tsx');
    expect(page).toContain("qrTrim.length > 300 ? 'Adres en çok 300 karakter olabilir'");
    expect(page).not.toMatch(/value=\{draft\.qrUrl\}[^>]*maxLength/);
    // uqr bu boyu karekoda sığdıramaz: QrCode bunu yakalar
    expect(() => encode(`https://laffogato.net/${'x'.repeat(2400)}`, { ecc: 'M', border: 2 })).toThrow();
    expect(src('src/components/QrCode.tsx')).toMatch(/try \{\s*qr = encode\(value/);
  });

  it("'Ekranı aç' ve kurulum adresi demonun önekini korur (appUrl)", () => {
    const page = src('src/pages/admin/DisplayAdmin.tsx');
    expect(page).toContain("const screenUrl = appUrl('/musteri-ekrani?ekran=kasa');");
    expect(page).not.toMatch(/href="\/musteri-ekrani/);
  });
});

