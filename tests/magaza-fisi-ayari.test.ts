import { readFileSync } from 'node:fs';
import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { paraAyarla } from '@shared/money';
import { vergiAyarla } from '@shared/vergi';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Mağazanın sade fişi (Kenya mağazasının isteği, 21 Aralık 2026; 0.87.0): ayarlar `receiptVat` (KDV dökümü) ve
 * `receiptRightMargin` (sağ güvenlik payı, mm) ile dili Türkçe olmayan mağazaya bir kez yazılan hazır değerler
 * (server/lib/settings.ts `magazaFisiniSadelestir`): açılışta, profil sonradan gelince, bekleyen profil uygulanınca ve
 * panelden kurulumda. Kafede ve fişi Türkçe olan mağazada hiçbir satır yazılmaz. Fişin kendisi: tests/fis-kenya.test.ts
 * (KDV'siz), tests/fis-bicimi.test.ts (pay), e2e/fis.mjs (kâğıtta)
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] };
const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'iade'] };
const { sektor: _sektor, ...KAFE_ALANLARI } = KE;
const KE_KAFE = { ...KAFE_ALANLARI, isTuru: 'kafe' };
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] };
const TR_MAGAZA_EN = { ...TR_MAGAZA, dil: 'en' };

const YUKSELTMELER = 'ayar-guncellemeleri';
const SADE = { receiptStoreCopy: false, receiptVat: false, receiptRightMargin: 4 };
const BUGUNKU = { receiptStoreCopy: true, receiptVat: true, receiptRightMargin: 0 };
const ALANLAR = ['receiptStoreCopy', 'receiptVat', 'receiptRightMargin'] as const;

let h: Harness;
let s: typeof import('../server/lib/settings');
let pp: typeof import('../server/sync/panel-profil');
let c: typeof import('../server/db/client');

beforeAll(async () => {
  h = await startApp();
  s = await import('../server/lib/settings');
  pp = await import('../server/sync/panel-profil');
  c = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  paraAyarla(null);
  vergiAyarla(null);
  h?.cleanup();
});

/** Fiş ayarları hiç yazılmamış, profili gelmemiş kasa; açılışın tek seferlik düzeltmeleri henüz çalışmadı */
beforeEach(() => {
  c.db.delete(c.schema.settings).where(inArray(c.schema.settings.key, [...ALANLAR, 'receiptInfoSlip'])).run();
  c.db.delete(c.schema.syncState).where(inArray(c.schema.syncState.key, [YUKSELTMELER, 'panel.profil'])).run();
  s.ayarOnbelleginiBirak();
});

const fisAyarlari = () => Object.fromEntries(ALANLAR.map((k) => [k, s.getSettings()[k]]));
const ayarSatirlari = () => JSON.stringify(c.db.select().from(c.schema.settings).all());
/** Kasa yeniden açılır (server/index.ts sırası) */
const acilis = () => {
  s.ayarOnbelleginiBirak();
  s.upgradeRoleSets();
  s.upgradeStoredSettings();
};

describe('sade fişin tek seferlik ayarı', () => {
  it('kurulu İngilizce mağaza (güncelleme): açılışta üç değer bir kez yazılır; sahibin sonraki seçimi yeniden açılışta kalır', async () => {
    // Güncellemeden önce profili uygulanmış kasa: 0.86'nın kaydı, yeni ayarlar yok
    s.upgradeStoredSettings();
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    c.db.delete(c.schema.settings).where(inArray(c.schema.settings.key, ['receiptVat', 'receiptRightMargin'])).run();
    s.updateSettings({ receiptStoreCopy: true });
    s.setSyncState(YUKSELTMELER, (s.getSyncState<string[]>(YUKSELTMELER) ?? []).filter((x) => x !== 'magaza-fisi-sade'));
    expect(fisAyarlari()).toEqual(BUGUNKU);

    acilis();
    expect(fisAyarlari()).toEqual(SADE);
    // Müşteri nüshası kapanmaz
    expect(s.getSettings().receiptInfoSlip).toBe(true);

    await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: true, receiptVat: true, receiptRightMargin: 2 });
    acilis();
    expect(fisAyarlari()).toEqual({ receiptStoreCopy: true, receiptVat: true, receiptRightMargin: 2 });
    // Payı bilerek sıfırlayan sahip de
    await h.ok('patron', 'PUT', '/admin/settings', { receiptRightMargin: 0 });
    acilis();
    expect(s.getSettings().receiptRightMargin).toBe(0);
  });

  it('profil ilk açılıştan sonra gelince (panelden yeni kurulum) hemen; aynı ya da değişen profil sahibin seçimini ezmez', async () => {
    acilis();
    expect(fisAyarlari()).toEqual(BUGUNKU);
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    expect(fisAyarlari()).toEqual(SADE);

    await h.ok('patron', 'PUT', '/admin/settings', { receiptStoreCopy: true, receiptVat: true, receiptRightMargin: 6 });
    const secim = { receiptStoreCopy: true, receiptVat: true, receiptRightMargin: 6 };
    expect(pp.profilHaber(KE)).toBe('ayni');
    // Panelde özellik eklendi, sonra dil Türkçeye alınıp geri döndü: işaret kalıcı
    expect(pp.profilHaber({ ...KE, ozellikler: ['barkod', 'iade'] })).toBe('uygulandi');
    expect(pp.profilHaber({ ...KE, dil: 'tr' })).toBe('uygulandi');
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    acilis();
    expect(fisAyarlari()).toEqual(secim);
  });

  it('gün açıkken gelen profil gün kapanınca uygulanır, ayar da o zaman yazılır', async () => {
    acilis();
    await h.ok('kasa', 'POST', '/cash/day/open', { openingCash: 0 });
    try {
      expect(pp.profilHaber(KE)).toBe('bekliyor');
      expect(fisAyarlari()).toEqual(BUGUNKU);
    } finally {
      c.db.update(c.schema.businessDays).set({ closedAt: Date.now(), trainingDay: true }).run();
    }
    expect(pp.applyPendingProfil()).toBe(true);
    expect(fisAyarlari()).toEqual(SADE);
  });

  it('profil açılışın düzeltmelerinden önce gelirse (tarayıcı demosu) işyeri nüshası geri açılmaz', () => {
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    acilis();
    expect(fisAyarlari()).toEqual(SADE);
    expect(s.getSettings().receiptInfoSlip).toBe(true);
    expect(s.getSyncState<string[]>(YUKSELTMELER)).toEqual(expect.arrayContaining(['fis-iki-nusha', 'magaza-fisi-sade']));
  });

  it('panelden kurulum (kurulum kodunun yanıtı): İngilizce mağaza sade fişle başlar, Türkçe mağaza bugünkü fişle', async () => {
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    const { SITESIZ_KEY } = await import('../server/sync/sitesiz-kurulum');
    const { TOHUM_KEY } = await import('../server/db/seed');
    const kur = (profil: unknown) => {
      c.db.delete(c.schema.syncState).where(eq(c.schema.syncState.key, SITESIZ_KEY)).run();
      s.setSyncState(TOHUM_KEY, { at: 1, kategoriler: [], urunler: [], gruplar: [], bolumler: [], masalar: [] });
      acilis();
      kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, profil } as never, Date.now());
      acilis();
      return fisAyarlari();
    };
    expect(kur(TR_MAGAZA)).toEqual(BUGUNKU);
    expect(kur(KE)).toEqual(SADE);
  });

  it('dili İngilizce Türkiye mağazası da sade: ülkeye değil fişin diline ve iş türüne bakılır', () => {
    acilis();
    expect(pp.profilHaber(TR_MAGAZA_EN)).toBe('uygulandi');
    expect(fisAyarlari()).toEqual(SADE);
  });

  it.each([
    ['profilsiz kasa (Türkiye kafesi)', null],
    ['dili İngilizce kafe', KE_KAFE],
    ['Türkçe mağaza', TR_MAGAZA],
  ])('%s: hiçbir satır yazılmaz, fiş ayarları bugünkü gibi', (_ad, profil) => {
    acilis();
    const once = ayarSatirlari();
    if (profil) expect(pp.profilHaber(profil)).toBe('uygulandi');
    acilis();
    expect(ayarSatirlari()).toBe(once);
    expect(fisAyarlari()).toEqual(BUGUNKU);
    expect(s.getSyncState<string[]>(YUKSELTMELER)).not.toContain('magaza-fisi-sade');
  });
});

/**
 * Yapıldı işaretleri tek listededir (`sync_state` "ayar-guncellemeleri") ve birkaç düzeltme aynı listeye yazar. Bir
 * düzeltmenin işareti ötekinin eski kopyasıyla ezilirse düzeltme ikinci kez çalışır ve sahibin seçimini geri alır
 */
describe('başka bir düzeltmenin araya yazdığı işaret', () => {
  const isaretler = () => s.getSyncState<string[]>(YUKSELTMELER) ?? [];
  /** `ayar` satırı yazılınca, aynı işlemin ortasında, listeye başka bir düzeltmenin işareti düşer */
  const arayaYaz = (ayar: string, isaret: string) =>
    c.db.run(
      sql.raw(
        `CREATE TEMP TRIGGER araya AFTER INSERT ON settings WHEN NEW.key = '${ayar}' BEGIN UPDATE sync_state SET value = json_insert(value, '$[#]', '${isaret}') WHERE key = '${YUKSELTMELER}'; END`,
      ),
    );
  const kaldir = () => c.db.run(sql.raw('DROP TRIGGER IF EXISTS araya'));

  it('sade fiş yazılırken araya yazılan işaret kaybolmaz; iki işaret ve sahibin seçimi yeniden açılışta kalır', async () => {
    acilis();
    const once = isaretler();
    arayaYaz('receiptRightMargin', 'baska-duzeltme');
    try {
      expect(pp.profilHaber(KE)).toBe('uygulandi');
    } finally {
      kaldir();
    }
    expect(fisAyarlari()).toEqual(SADE);
    expect([...isaretler()].sort()).toEqual([...once, 'baska-duzeltme', 'magaza-fisi-sade'].sort());
    await h.ok('patron', 'PUT', '/admin/settings', { receiptVat: true, receiptRightMargin: 6 });
    acilis();
    expect(fisAyarlari()).toEqual({ receiptStoreCopy: false, receiptVat: true, receiptRightMargin: 6 });
    expect(isaretler()).toEqual(expect.arrayContaining([...once, 'baska-duzeltme', 'magaza-fisi-sade']));
  });

  it('açılışın öteki düzeltmeleri de listeyi eski kopyasıyla ezmez', () => {
    s.setSyncState(YUKSELTMELER, ['zayi-nedeni', 'indirim-ogrenci-calisan']);
    arayaYaz('receiptInfoSlip', 'baska-duzeltme');
    try {
      s.upgradeStoredSettings();
    } finally {
      kaldir();
    }
    expect([...isaretler()].sort()).toEqual(['adres-varsayilani', 'baska-duzeltme', 'fis-iki-nusha', 'indirim-ogrenci-calisan', 'zayi-nedeni']);
  });

  it('sade fiş açılışta işaret listesi okunmadan önce çalışır: sonuna eklenen düzeltme onun işaretini de görür', () => {
    const kaynak = readFileSync(new URL('../server/lib/settings.ts', import.meta.url), 'utf8');
    const govde = kaynak.slice(kaynak.indexOf('export function upgradeStoredSettings() {'));
    expect(govde.indexOf('magazaFisiniSadelestir();')).toBeGreaterThan(0);
    expect(govde.indexOf('magazaFisiniSadelestir();')).toBeLessThan(govde.indexOf('getSyncState<string[]>(SETTINGS_UPGRADES_KEY)'));
  });
});

describe('Uzaktan özeti (kasanın canlı durumu)', () => {
  it('iki ayar yalnız varsayılandan farklıyken gider: kafenin özeti önceki sürümle aynı, sade mağazanınki değerleriyle', async () => {
    const { kontrolDurumu } = await import('../server/sync/kontrol');
    const yeni = () => Object.fromEntries(Object.entries(kontrolDurumu().ayarlar ?? {}).filter(([k]) => k === 'receiptVat' || k === 'receiptRightMargin'));
    acilis();
    expect(yeni()).toEqual({});
    expect(pp.profilHaber(KE)).toBe('uygulandi');
    expect(yeni()).toEqual({ receiptVat: 'kapalı', receiptRightMargin: '4' });
    // Karşılaştırmanın yazılı varsayılanı kasanın varsayılanıyla aynı
    const { AYAR_FARKI_ALANLARI } = await import('@shared/ayar-farki');
    const yazili = AYAR_FARKI_ALANLARI.filter((a) => a.varsayilan !== undefined).map((a) => [a.key, a.varsayilan]);
    expect(yazili).toEqual([['receiptVat', s.PUBLIC_DEFAULTS.receiptVat], ['receiptRightMargin', s.PUBLIC_DEFAULTS.receiptRightMargin]]);
  });
});

describe('ayarların ucu ve açılış verisi', () => {
  it('varsayılandayken açılış verisinde alan yok (değiştirmemiş kasanın yanıtı bugünkü gibi); değişince gelir, Yönetim hep görür', async () => {
    const boot = async () => (await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap')).settings;
    expect(Object.keys(await boot()).filter((k) => k === 'receiptVat' || k === 'receiptRightMargin')).toEqual([]);
    expect(await h.ok('patron', 'GET', '/admin/settings')).toMatchObject({ receiptVat: true, receiptRightMargin: 0 });
    await h.ok('patron', 'PUT', '/admin/settings', { receiptVat: false, receiptRightMargin: 4 });
    expect(await boot()).toMatchObject({ receiptVat: false, receiptRightMargin: 4 });
    const kayit = (await h.ok<{ message: string }[]>('patron', 'GET', '/admin/audit?limit=5')).find((a) => a.message.includes('ayarları değiştirdi'))?.message;
    expect(kayit).toContain('Fişte KDV dökümü, Fişin sağ boşluğu (mm)');
  });

  it('sağ boşluk 0–12 mm tam sayı; ayar yetkisi olmayan değiştiremez', async () => {
    for (const mm of [0, 1, 12]) expect((await h.call('patron', 'PUT', '/admin/settings', { receiptRightMargin: mm })).status, String(mm)).toBe(200);
    for (const mm of [-1, 13, 2.5, '4', null]) expect((await h.call('patron', 'PUT', '/admin/settings', { receiptRightMargin: mm })).status, String(mm)).toBe(422);
    expect((await h.call('kasa', 'PUT', '/admin/settings', { receiptRightMargin: 4 })).status).toBe(403);
    expect(s.getSettings().receiptRightMargin).toBe(12);
  });
});
