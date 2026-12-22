import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Sitesiz kurulum uçtan uca (DS-2; server/sync/sitesiz-kurulum.ts), sahte panelle: yeni kasa (şubesiz, deneme modunda,
 * ilk açılışın L'Affogato tohumuyla) kurulum kodunu verir; panelin yanıtı üst düzeyde `site: false` ve `kip: 'panel'`
 * der (panel DS-1). Kasa L'Affogato menüsü, köşkün masa planı ve karaoke olmadan kalır, tek "Salon" bölümü ve 8 masa,
 * menünün kaynağı Asil yönetim paneli; fiş altında site adresi yok, işletme adı ve fiş başlığı yalnız panel `isletme`
 * verirse değişir (yoksa franchise markası kalır); personel, ödeme türleri ve istasyonlar yerinde. Dili İngilizce mağazada
 * fişe ve müşteriye görünen hazır metinler İngilizce, Türkçe mağazada bugünkü gibi (KP-19).
 * Tohum sırası: tohum kurulum yanıtından ÖNCE koşar (server/index.ts), yanıt sonra gelir.
 */

const KOD = 'Abc123_-'.repeat(4);
let h: Harness;
let dir: string;
let envFile: string;

const sitesiz = {
  ok: true,
  sube: { id: 'kadikoy', ad: 'Kadıköy' },
  baglanti: { LAFMALIYET_URL: 'https://ladmin.laffogato.net', LAFMALIYET_SYNC_SECRET: 's'.repeat(40) },
  site: false,
  kip: 'panel',
};

const fakeFetch = (json: unknown) => (async () => new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

beforeAll(async () => {
  h = await startApp({}, { branch: null });
  dir = mkdtempSync(join(tmpdir(), 'asilpos-sitesiz-'));
  envFile = join(dir, 'ayarlar.env');
  writeFileSync(envFile, '# ayarlar\n');
  process.env.ASILPOS_AYAR_DOSYASI = envFile;
});
afterAll(() => {
  delete process.env.ASILPOS_AYAR_DOSYASI;
  h.cleanup();
});

async function sayim() {
  const { db, schema } = await import('../server/db/client');
  const urunler = db.select().from(schema.products).all();
  return {
    urun: urunler.length,
    site: urunler.filter((p) => p.extSource === 'laffogato').length,
    karaoke: urunler.filter((p) => /karaoke/i.test(p.name)).length,
    kategori: db.select().from(schema.categories).all().length,
    grup: db.select().from(schema.optionGroups).all().length,
    bolumler: db.select().from(schema.sections).all().map((s) => s.name),
    masalar: db.select().from(schema.tables).all(),
    personel: db.select().from(schema.users).all().length,
    odeme: db.select().from(schema.paymentMethods).all().length,
    istasyon: db.select().from(schema.stations).all().length,
  };
}

describe('tohum sırası', () => {
  it('ilk açılışın tohumu kurulum yanıtından önce: L\'Affogato menüsü, köşk planı ve karaoke; satır kimlikleri kayıtta', async () => {
    const { getSyncState } = await import('../server/lib/settings');
    const { TOHUM_KEY, seedIfEmpty } = await import('../server/db/seed');
    const once = await sayim();
    expect(once.site).toBeGreaterThan(20);
    expect(once.karaoke).toBeGreaterThan(0);
    expect(once.bolumler).toEqual(['Salon', 'Bahçe', 'Üst kat', 'Karaoke']);
    const kayit = getSyncState<{ urunler: string[]; masalar: string[]; bolumler: string[] }>(TOHUM_KEY)!;
    expect(kayit.urunler).toHaveLength(once.urun);
    expect(kayit.masalar).toHaveLength(once.masalar.length);
    expect(kayit.bolumler).toHaveLength(4);
    // Kasa şubesiz açılır: şubeyi ve site bağını kurulum yanıtı verir
    const { getSettings } = await import('../server/lib/settings');
    expect(getSettings().branchId ?? null).toBeNull();
    // Veritabanı doluyken tohum yeniden koşmaz, kayıt değişmez
    expect(seedIfEmpty()).toBe(false);
    expect(getSyncState<{ urunler: string[] }>(TOHUM_KEY)!.urunler).toEqual(kayit.urunler);
  });
});

describe('sitesiz kurulum yanıtı (site: false, kip: panel)', () => {
  it('kasa menüsüz, tek Salon ile, karaokesiz ve panel kipinde kalır; marka yerinde, site adresi yok; personel ve ödeme türleri yerinde', async () => {
    const before = await sayim();
    writeFileSync(join(dir, 'kurulum-kodu.json'), JSON.stringify({ adres: 'https://ladmin.laffogato.net', kod: KOD }));
    const { redeemInstallCode } = await import('../server/sync/kurulum-kodu');
    const out = await redeemInstallCode({ dataDir: dir, fetchImpl: fakeFetch(sitesiz) });
    expect(out).toMatchObject({ ok: true, sube: { id: 'kadikoy', ad: 'Kadıköy' }, site: false });

    const after = await sayim();
    expect(after).toMatchObject({ urun: 0, site: 0, karaoke: 0, kategori: 0, grup: 0, bolumler: ['Salon'] });
    expect(after.masalar.map((t) => t.name)).toEqual(['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8']);
    expect(after.masalar.every((t) => t.kind === 'masa' && !t.hourlyRate)).toBe(true);
    expect(after).toMatchObject({ personel: before.personel, odeme: before.odeme, istasyon: before.istasyon });

    const { panelMenuKaydiKipi } = await import('../server/sync/panel-menu');
    expect(panelMenuKaydiKipi()).toBe('panel');
    const { getSettings, PUBLIC_DEFAULTS } = await import('../server/lib/settings');
    const s = getSettings();
    // Panel işletme adı vermedi: sitesiz şube franchise'tır, marka kalır (tasarım K-5, P-15); köşkün adresi kalkar
    expect(s).toMatchObject({ branchId: 'kadikoy', businessName: PUBLIC_DEFAULTS.businessName, receiptHeader: PUBLIC_DEFAULTS.receiptHeader, businessAddress: '', demoMode: true });
    expect(s.receiptFooter).not.toMatch(/laffogato/i);
    const { sitesizDurumu } = await import('../server/sync/sitesiz-kurulum');
    expect(sitesizDurumu()).toMatchObject({ temizlendi: true, neden: null, panel: true });
    // Site adresi yazılmadı; panel bağlantısı yazıldı
    const env = readFileSync(envFile, 'utf8');
    expect(env).toContain('LAFMALIYET_URL=https://ladmin.laffogato.net');
    expect(env).not.toContain('LAFFOGATO_URL');
    const { db, schema } = await import('../server/db/client');
    const audit = db.select().from(schema.auditLog).all();
    // Beklenen kurulum adımı bilgi kaydıdır: Genel bakış'ın dikkat isteyenlerine (uyarı ve alarm) düşmez
    const kayit = audit.find((r) => r.action === 'kurulum.sitesiz');
    expect(kayit).toMatchObject({ severity: 'info' });
    expect(kayit!.message).toContain('Kadıköy');
    expect(kayit!.message).not.toMatch(/site|laffogato/i);
    expect(audit.some((r) => r.action === 'menu.kaynak' && r.message.includes('kurulumda'))).toBe(true);
  });

  it('kasanın açılış verisi: ürün yok, tek bölüm, masalar satışa hazır (patron giriş yapar)', async () => {
    const boot = await h.ok<{ products: unknown[]; tables: { kind: string }[]; sections: { name: string }[] }>('patron', 'GET', '/bootstrap');
    expect(boot.products).toHaveLength(0);
    expect(boot.sections.map((s) => s.name)).toEqual(['Salon']);
    expect(boot.tables.filter((t) => t.kind === 'masa')).toHaveLength(8);
  });

  it('yanıt yeniden gelirse (Yönetim konsolu hesabıyla bağlama) bir şey değişmez; kasada açılan masa kalır', async () => {
    const { db, schema } = await import('../server/db/client');
    const salon = db.select().from(schema.sections).get()!;
    db.insert(schema.tables).values({ id: 'yeni-masa', sectionId: salon.id, name: 'S9', seats: 2, x: 5, y: 70, w: 20, h: 20 }).run();
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, site: false, kip: 'panel' }, Date.now());
    const after = await sayim();
    expect(after.bolumler).toEqual(['Salon']);
    expect(after.masalar).toHaveLength(9);
  });
});

describe('panel işletmenin adını verirse', () => {
  it('işletme adı ve fiş başlığı onun olur (yalnız varsayılandaysa)', async () => {
    const { db, schema } = await import('../server/db/client');
    const { setSyncState, updateSettings, PUBLIC_DEFAULTS, getSettings } = await import('../server/lib/settings');
    const { SITESIZ_KEY, sitesizKurulum } = await import('../server/sync/sitesiz-kurulum');
    const { TOHUM_KEY } = await import('../server/db/seed');
    // Temizlenmiş kasayı yeniden kurulmamış say: boş tohum kaydı, varsayılan adlar
    db.delete(schema.syncState).where(eq(schema.syncState.key, SITESIZ_KEY)).run();
    setSyncState(TOHUM_KEY, { at: 1, kategoriler: [], urunler: [], gruplar: [], bolumler: [], masalar: [] });
    updateSettings({ businessName: PUBLIC_DEFAULTS.businessName, receiptHeader: PUBLIC_DEFAULTS.receiptHeader });
    expect(sitesizKurulum({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, isletme: 'Kahve Evi' })).toMatchObject({ temizlendi: true });
    expect(getSettings()).toMatchObject({ businessName: 'Kahve Evi', receiptHeader: 'Kahve Evi' });
  });
});

describe('karşılama sihirbazı (Genel bakış)', () => {
  it('site bağı olmayan kasada menü adımı site sözü geçmeden yazılır', async () => {
    const r = await h.ok<{ steps: { key: string; title: string; detail: string; done: boolean }[] }>('patron', 'GET', '/admin/kurulum');
    const menu = r.steps.find((s) => s.key === 'menu')!;
    expect(menu).toMatchObject({ title: 'Menü', done: false });
    expect(`${menu.title} ${menu.detail}`).not.toMatch(/(^|[^\p{L}])(site|uygulama|web|laffogato)/iu);
  });
});

/**
 * Mağazanın hazır metinleri şubenin dilinde (KP-19): profil kurulum yanıtında gelir, kurulum fiş altını, nedenleri, boy
 * adlarını, müşteri ekranını ve örnek hesapların adını profilin diliyle yazar. Her deneme kasayı kurulumdan önceki haline
 * (tohumun ayarları ve hesapları, açılışın tek seferlik ayar düzeltmeleri yapılmış) döndürür
 */
describe('mağazanın hazır metinleri şubenin dilinde (KP-19)', () => {
  const KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }] }, ozellikler: ['barkod'] };
  const TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] };
  const METINLER = ['receiptFooter', 'voidReasons', 'discountReasons', 'compReasons', 'odenmezReasons', 'zayiReasons', 'sizeLabels', 'customerDisplay'] as const;
  const TURKCE = {
    voidReasons: ['Yanlış giriş', 'Müşteri vazgeçti', 'Ürün bitti', 'Geç kaldı', 'Hatalı hazırlandı'],
    discountReasons: ['Öğrenci', 'Çalışan'],
    compReasons: ['Müdavim', 'Doğum günü', 'Gecikme özrü', 'Personel', 'Tadım'],
    odenmezReasons: ['Personel yemeği', 'Patron hesabı', 'Müşteri şikâyeti', 'Deneme'],
    zayiReasons: ['Döküldü', 'Yanlış hazırlandı', 'Bozuk / bayat', 'Müşteri iade etti'],
    sizeLabels: { M: 'Orta', L: 'Büyük' },
  };

  /** Kurulum yanıtı verilmemiş kasa; `once` kurulumdan önce kasada elle yapılmış değişiklik */
  async function kur(profil: unknown, once: (t: typeof import('../server/lib/settings')) => void = () => {}) {
    const { db, schema } = await import('../server/db/client');
    const ayarlar = await import('../server/lib/settings');
    const { SITESIZ_KEY } = await import('../server/sync/sitesiz-kurulum');
    const { TOHUM_KEY, DEMO_USERS } = await import('../server/db/seed');
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    db.delete(schema.syncState).where(inArray(schema.syncState.key, [SITESIZ_KEY, 'ayar-guncellemeleri'])).run();
    db.delete(schema.settings).where(inArray(schema.settings.key, [...METINLER])).run();
    ayarlar.ayarOnbelleginiBirak();
    ayarlar.setSyncState(TOHUM_KEY, { at: 1, kategoriler: [], urunler: [], gruplar: [], bolumler: [], masalar: [] });
    for (const u of DEMO_USERS) db.update(schema.users).set({ name: u.name, active: true }).where(eq(schema.users.role, u.role)).run();
    // Açılış (server/index.ts): tek seferlik düzeltmeler kurulum yanıtından önce; indirim nedenlerini kayda yazar
    ayarlar.upgradeStoredSettings();
    expect(db.select().from(schema.settings).all().some((r) => r.key === 'discountReasons')).toBe(true);
    once(ayarlar);
    kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, profil } as never, Date.now());
    // Kurulumdan sonra yeniden açılış: düzeltmeler yinelenmez, yazılan metin kalır
    ayarlar.upgradeStoredSettings();
    const s = ayarlar.getLocalSettings();
    return {
      metin: Object.fromEntries(METINLER.map((k) => [k, s[k]])) as Pick<typeof s, (typeof METINLER)[number]>,
      kayitli: db.select().from(schema.settings).all().map((r) => r.key).filter((k) => (METINLER as readonly string[]).includes(k)).sort(),
      hesap: db.select().from(schema.users).all().filter((u) => u.active).map((u) => `${u.role}|${u.name}`).sort(),
      giris: await girisEkrani(),
    };
  }

  const INGILIZCE_PINLER = [{ name: 'Owner', pin: '1897' }, { name: 'Manager', pin: '2468' }, { name: 'Cashier', pin: '1111' }];
  const girisEkrani = () => h.ok<{ users: { name: string }[]; demoPins: { name: string; pin: string }[] }>('', 'GET', '/auth/users');
  /** Yönetim › Personel'den ad değişikliği (patron) */
  async function adiDegistir(rol: 'patron' | 'mudur' | 'kasiyer', name: string) {
    const { db, schema } = await import('../server/db/client');
    const u = db.select().from(schema.users).where(eq(schema.users.role, rol)).get()!;
    await h.ok('patron', 'PATCH', `/admin/users/${u.id}`, { name });
  }

  it('İngilizce profil (Kenya): fiş altı, nedenler, boy adları, müşteri ekranı ve örnek hesaplar İngilizce; yeniden açılışta kalır', async () => {
    const { PUBLIC_DEFAULTS } = await import('../server/lib/settings');
    const { metin, hesap, giris } = await kur(KE);
    expect(metin).toEqual({
      receiptFooter: 'Thank you for shopping with us',
      voidReasons: ['Entered by mistake', 'Customer changed their mind', 'Exchange / size', 'Out of stock', 'Damaged item'],
      discountReasons: ['Student', 'Staff'],
      compReasons: ['Regular customer', 'Birthday', 'Goodwill gesture', 'Staff', 'Sample'],
      odenmezReasons: ['Staff use', "Owner's account", 'Customer complaint', 'Test sale'],
      zayiReasons: ['Broken', 'Damaged packaging', 'Faulty item', 'Returned by customer'],
      sizeLabels: { M: 'Medium', L: 'Large' },
      customerDisplay: { ...PUBLIC_DEFAULTS.customerDisplay, welcomeTitle: 'Welcome', welcomeSubtitle: '', thanksTitle: 'Thank you for shopping with us', qrLabel: 'Scan with your phone' },
    });
    expect(JSON.stringify(metin)).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    expect(hesap).toEqual(['kasiyer|Cashier', 'mudur|Manager', 'patron|Owner']);
    // Giriş ekranının örnek PIN'leri de aynı adlarla
    expect(giris.users.map((u) => u.name)).toEqual(['Cashier', 'Manager', 'Owner']);
    expect(giris.demoPins).toEqual(INGILIZCE_PINLER);
    // Ödenmez penceresinin önerileri kurulumun listesinde (shared/comp.ts)
    const { odenmezSuggestion } = await import('@shared/comp');
    for (const rol of ['patron', 'kasiyer'] as const) expect(metin.odenmezReasons).toContain(odenmezSuggestion('user', rol, { dil: 'en', nedenler: metin.odenmezReasons }));
    // Ekranlar açılış verisinden okur; metinler Yönetim › Ayarlar'ın sınırlarına sığar (aynı değerlerle kayıt geçer)
    const boot = await h.ok<{ settings: Record<string, unknown> }>('kasa', 'GET', '/bootstrap');
    expect(boot.settings).toMatchObject(metin);
    await h.ok('patron', 'PUT', '/admin/settings', metin);
  });

  it('Türkçe profil (mağaza, Türkiye): yazılan değerler bugünkü gibi; yalnız fiş altından site adresi ve müşteri ekranından kafenin sloganı kalkar, hesap adları yerinde', async () => {
    const { PUBLIC_DEFAULTS } = await import('../server/lib/settings');
    const { metin, kayitli, hesap, giris } = await kur(TR);
    expect(metin).toEqual({ ...TURKCE, receiptFooter: 'Bizi tercih ettiğiniz için teşekkürler', customerDisplay: { ...PUBLIC_DEFAULTS.customerDisplay, welcomeSubtitle: '' } });
    // Kurulum yalnız fiş altını yazar; indirim nedenleri ve boşalan slogan (M-K3) açılışın tek seferlik düzeltmelerinden
    expect(kayitli).toEqual(['customerDisplay', 'discountReasons', 'receiptFooter']);
    expect(hesap).toEqual(['kasiyer|Kasa', 'mudur|Müdür', 'patron|Patron']);
    expect(giris.demoPins).toEqual([{ name: 'Patron', pin: '1897' }, { name: 'Müdür', pin: '2468' }, { name: 'Kasa', pin: '1111' }]);
  });

  it('kurulumdan önce kasada değiştirilmiş metin ve hesap adı İngilizce profilde de kalır', async () => {
    const { db, schema } = await import('../server/db/client');
    const { metin, hesap, giris } = await kur(KE, (ayarlar) => {
      ayarlar.updateSettings({ voidReasons: ['Wrong colour'], receiptFooter: 'Karibu tena' });
      db.update(schema.users).set({ name: 'Akinyi' }).where(eq(schema.users.role, 'mudur')).run();
    });
    expect(metin).toMatchObject({ voidReasons: ['Wrong colour'], receiptFooter: 'Karibu tena', discountReasons: ['Student', 'Staff'], sizeLabels: { M: 'Medium', L: 'Large' } });
    expect(hesap).toEqual(['kasiyer|Cashier', 'mudur|Akinyi', 'patron|Owner']);
    // Adı değişen hesabın örnek PIN'i de İngilizce adla: liste karışık dilli kalmaz
    expect(giris.demoPins).toEqual(INGILIZCE_PINLER);
  });

  it('örnek PIN listesi tek dilde: İngilizce mağazada kurulumdan sonra hesap adı değişince de İngilizce', async () => {
    await kur(KE);
    await adiDegistir('mudur', 'Grace');
    expect((await girisEkrani()).demoPins).toEqual(INGILIZCE_PINLER);
    await adiDegistir('kasiyer', 'Otieno');
    await adiDegistir('patron', 'Wanjiru');
    expect((await girisEkrani()).demoPins).toEqual(INGILIZCE_PINLER);
  });

  it('örnek PIN listesi: hesapları Türkçe adla kurulmuş İngilizce mağazada ve Türkçe profilde bugünkü gibi', async () => {
    const { db, schema } = await import('../server/db/client');
    const { DEMO_USERS } = await import('../server/db/seed');
    const turkce = [{ name: 'Patron', pin: '1897' }, { name: 'Müdür', pin: '2468' }, { name: 'Kasa', pin: '1111' }];
    // Önceki sürümle kurulmuş İngilizce mağaza: örnek hesaplar tohumun adıyla duruyor, biri sonradan değişmiş
    await kur(KE);
    for (const u of DEMO_USERS) db.update(schema.users).set({ name: u.name }).where(eq(schema.users.role, u.role)).run();
    expect((await girisEkrani()).demoPins).toEqual(turkce);
    await adiDegistir('mudur', 'Grace');
    expect((await girisEkrani()).demoPins).toEqual(turkce);
    // Türkçe mağazada hesaba elle "Manager" adı verilse de liste Türkçe
    await kur(TR);
    await adiDegistir('mudur', 'Manager');
    expect((await girisEkrani()).demoPins).toEqual(turkce);
  });

  it('ayrım mağazanın dilinden: Türkçe dilli Kenya mağazasında ve kafede hazır İngilizce metin yok', async () => {
    const { onAyarMetinleri } = await import('../server/sync/sitesiz-kurulum');
    const { VARSAYILAN_PROFIL } = await import('@shared/profil');
    const p = (o: object) => ({ ...VARSAYILAN_PROFIL, ...o }) as typeof VARSAYILAN_PROFIL;
    expect(onAyarMetinleri(p({ isTuru: 'perakende', dil: 'en' }))).not.toBeNull();
    for (const o of [{}, { isTuru: 'perakende' }, { isTuru: 'perakende', ulke: 'KE' }, { ulke: 'KE', dil: 'en' }]) expect(onAyarMetinleri(p(o))).toBeNull();
  });
});
