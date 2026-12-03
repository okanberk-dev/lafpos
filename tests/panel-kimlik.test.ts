import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * İşletme ve şube kimliği tek yerden (TUT-1 PR-4): Asil yönetim panelinin bağlantı yanıtındaki `kimlik` alanı kasanın yerel
 * ayarının üstüne biner (fiş, başlık, bildirim), yerel değer silinmez; panel alanı göndermeyi bırakınca ya da bağlantı
 * kaldırılınca yerel değer geri gelir. Ayarlar ekranı panelden gelen alanı kilitli gösterir, kayıt onu yazmaz.
 * docs/03-ENTEGRASYON.md §4b "Kimlik".
 */
let h: Harness;
beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: 'https://ladmin.laffogato.net', lafmaliyetToken: 'l'.repeat(40) });
  await h.ok('patron', 'PUT', '/admin/settings', { branchId: 'marina' });
});
afterAll(() => h.cleanup());

const answer = (extra: Record<string, unknown> = {}) => ({ ok: true, surum: 'abcdef0123456789', ...extra });
const reply = (status: number, json: unknown) => (async () => ({ status, json })) as never;
async function pull(status: number, json: unknown) {
  const { pullConnections } = await import('../server/sync/baglanti-dagitim');
  return pullConnections({ fetchImpl: reply(status, json) });
}
const ayarlar = async () => (await import('../server/lib/settings')).getSettings();
type Ekran = Record<string, unknown> & { panelden: Record<string, string> };

describe('yanıt ayrışması (saf)', () => {
  it('dolu alanlar ayara çevrilir; boş, metin olmayan ve denetim karakteri düşer; geçersiz yanıt dokunmaz', async () => {
    const { kimlikOku } = await import('../server/sync/panel-kimlik');
    expect(kimlikOku({ ok: false, kimlik: { isletme: 'X' } })).toBeUndefined();
    expect(kimlikOku(null)).toBeUndefined();
    expect(kimlikOku({ ok: true })).toBeNull();
    expect(kimlikOku({ ok: true, kimlik: null })).toBeNull();
    expect(kimlikOku({ ok: true, kimlik: { isletme: '  ', adres: 5 } })).toBeNull();
    expect(kimlikOku({ ok: true, kimlik: { isletme: " L'Affogato\u0007 ", adres: 'Marina, Tuzla\nİstanbul', telefon: '0216 000 00 00', fisAlt: 'Teşekkürler\nlaffogato.net', bilinmeyen: 'x' } })).toEqual({
      businessName: "L'Affogato",
      businessAddress: 'Marina, Tuzlaİstanbul',
      businessPhone: '0216 000 00 00',
      receiptFooter: 'Teşekkürler\nlaffogato.net',
    });
    expect(kimlikOku({ ok: true, kimlik: { adres: 'a'.repeat(500) } })!.businessAddress).toHaveLength(200);
  });
});

describe('kasada', () => {
  it('panelin değeri yerelin üstüne biner, yerel değer saklı kalır; alan kalkınca yerel geri gelir', async () => {
    await h.ok('patron', 'PUT', '/admin/settings', { businessName: 'Yerel ad', businessAddress: 'Yerel adres' });
    await pull(200, answer({ kimlik: { isletme: "L'Affogato Marina", adres: 'Marina, Tuzla' } }));
    expect(await ayarlar()).toMatchObject({ businessName: "L'Affogato Marina", businessAddress: 'Marina, Tuzla' });
    // Fişin ve başlığın okuduğu ayarlar
    const boot = await h.ok<{ settings: Record<string, unknown> }>('kasa', 'GET', '/bootstrap');
    expect(boot.settings).toMatchObject({ businessName: "L'Affogato Marina", businessAddress: 'Marina, Tuzla' });
    // Ayarlar ekranı yerel değeri ve panelin değerini ayrı görür
    const ekran = await h.ok<Ekran>('patron', 'GET', '/admin/settings');
    expect(ekran).toMatchObject({ businessName: 'Yerel ad', businessAddress: 'Yerel adres', panelden: { businessName: "L'Affogato Marina", businessAddress: 'Marina, Tuzla' } });
    // Bütün formu yeniden gönderen kayıt panelden gelen alanı yazmaz; öteki alan yazılır
    const kayit = await h.ok<Ekran>('patron', 'PUT', '/admin/settings', { businessName: 'Ezmeye çalışan', businessAddress: 'Ezmeye çalışan', receiptHeader: 'Yeni üst' });
    expect(kayit).toMatchObject({ businessName: 'Yerel ad', businessAddress: 'Yerel adres', receiptHeader: 'Yeni üst' });
    // İstek başarısız: son değer kalır
    await pull(500, { error: 'x' });
    expect((await ayarlar()).businessName).toBe("L'Affogato Marina");
    // Panel kimliği göndermeyi bıraktı (eski panel ya da alan kaldırıldı): yerel geri gelir
    await pull(200, answer());
    expect(await ayarlar()).toMatchObject({ businessName: 'Yerel ad', businessAddress: 'Yerel adres', receiptHeader: 'Yeni üst' });
    expect((await h.ok<Ekran>('patron', 'GET', '/admin/settings')).panelden).toEqual({});
  });

  it('bağlantı kaldırılınca saklanan kimlik binmez', async () => {
    await pull(200, answer({ kimlik: { isletme: 'Panel adı' } }));
    expect((await ayarlar()).businessName).toBe('Panel adı');
    const { env } = await import('../server/env');
    const { kimlikKosulu } = await import('../server/lib/settings');
    const url = env.lafmaliyetUrl;
    Object.assign(env, { lafmaliyetUrl: '' });
    // Koşul her okumada değerlendirilir; önbellek ayar yazımıyla düşer
    kimlikKosulu(() => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32);
    expect((await ayarlar()).businessName).toBe('Yerel ad');
    Object.assign(env, { lafmaliyetUrl: url });
    kimlikKosulu(() => !!env.lafmaliyetUrl && env.lafmaliyetToken.length >= 32);
    expect((await ayarlar()).businessName).toBe('Panel adı');
    await pull(200, answer());
  });
});

describe('adres varsayılanı', () => {
  it('yeni kasada boş; kurulu kasada kayıtsız adres eski varsayılanla bir kez yazılır, kayıtlı olana dokunulmaz', async () => {
    const { db, schema, tx } = await import('../server/db/client');
    const { eq } = await import('drizzle-orm');
    const s = await import('../server/lib/settings');
    expect(s.PUBLIC_DEFAULTS.businessAddress).toBe('');
    const sifirla = () => {
      db.delete(schema.settings).where(eq(schema.settings.key, 'businessAddress')).run();
      const done = (s.getSyncState<string[]>('ayar-guncellemeleri') ?? []).filter((x) => x !== 'adres-varsayilani');
      s.setSyncState('ayar-guncellemeleri', done);
      tx((t) => s.updateSettings({}, t));
    };
    // Kasada gün ya da adisyon var mı: bu testin kasası kurulu sayılır mı
    const kurulu = !!db.select().from(schema.businessDays).limit(1).get() || !!db.select().from(schema.orders).limit(1).get();
    sifirla();
    s.upgradeStoredSettings();
    expect(s.getLocalSettings().businessAddress).toBe(kurulu ? s.ESKI_ADRES_VARSAYILANI : '');
    // Kayıtlı adres hiç değişmez
    sifirla();
    await h.ok('patron', 'PUT', '/admin/settings', { businessAddress: 'Kendi adresi' });
    s.upgradeStoredSettings();
    expect(s.getLocalSettings().businessAddress).toBe('Kendi adresi');
  });
});
