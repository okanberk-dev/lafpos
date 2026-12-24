import { readFileSync } from 'node:fs';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hijyenUygun, iadeNo, iadeSuresi, sureDisiMi, varsayilanStokaDoner } from '@shared/iade';
import { iadeKdvDokumu, iadeSatirTutari, iadeYoluSiniri } from '@shared/order-calc';
import { ALL_PERMISSIONS, effectivePermissions, ROLE_DEFAULTS } from '@shared/permissions';
import { ekAcik, ekranAcik, ekYetkileriniSuz, PROFIL_EKRANLARI, yetkiAcik, yetkiSayaci } from '@shared/profil-ekranlari';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import { addDays, businessDate } from '@shared/time';
import type { BootstrapDTO, IadeAramaSatiri, IadeBelgesiDTO, IadeBugunSatiri, IadeSiparisDTO, OrderDTO, ZSummary } from '@shared/types';
import { type Harness, PINS, startApp } from './harness';

/**
 * Günler arası iade (KP-17a; docs/kenya/iade-tasarim.md, server/services/iade.ts, server/routes/iade.ts): mağaza kasasında
 * önceki iş günlerinin fişinden iade belgesi. Saf hesap (orantılı indirim payı, kısmi adet, yuvarlamanın son iadede
 * kapanması, çok oranlı KDV dökümü, yolların sınırı), kapı (yalnız mağaza ve `iade` özelliği), göç (yalnız ekleme) ve
 * veritabanıyla akış: arama, döküm, adet sınırı (aynı kalem iki kez, eşzamanlı iki iade), ikram ve iptal kalem, online
 * sipariş, süre ve süre dışı onay, hijyen, yetki ve PIN, yollar ve işlem kodu, stok (satılabilir ve hasarlı), beklenen
 * nakit, asıl günün Z'si ve gövdesinin değişmemesi, bugünün cirosu, Z ve gün yükü bloğu, eğitim ayrımı, işlem ortasında
 * hata, "Denemeyi bitir". Kafe kasasının kilidi: tests/iade-kafe-sabit.test.ts
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara', 'stok', 'iade'] } as const;
const ETIKETLI = { ...MAGAZA, ozellikler: [...MAGAZA.ozellikler, 'etiket'] };
const IADESIZ = { ...MAGAZA, ozellikler: ['barkod', 'mobilpara', 'stok'] } as const;
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['iade'] } as const;
const profil = (p: unknown) => p as SubeProfili;
const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('saf hesap', () => {
  it('kısmi adet kalemin net payından; yuvarlama son iadede kapanır, toplam net tutarı aşmaz', () => {
    // 10,00 üç adet: 3,34 + 3,33 + 3,33
    expect(iadeSatirTutari(1000, 3, 0, 0, 1)).toBe(334);
    expect(iadeSatirTutari(1000, 3, 1, 334, 1)).toBe(333);
    expect(iadeSatirTutari(1000, 3, 2, 667, 1)).toBe(333);
    // Önce ikisi, sonra sonuncusu: yine 10,00
    expect(iadeSatirTutari(1000, 3, 0, 0, 2)).toBe(667);
    expect(iadeSatirTutari(1000, 3, 2, 667, 1)).toBe(333);
    // Tam şilin (kesir 0): paylar 100'ün katı, artan ilk paya; son iade kalanı kapatır
    expect(iadeSatirTutari(1_000_000, 3, 0, 0, 1, 0)).toBe(333_400);
    expect(iadeSatirTutari(1_000_000, 3, 1, 333_400, 2, 0)).toBe(666_600);
    // Kalandan fazla adet kalana iner; kalan yoksa sıfır; tutarsız kalem sıfır
    expect(iadeSatirTutari(1000, 3, 2, 667, 5)).toBe(333);
    expect(iadeSatirTutari(1000, 3, 3, 1000, 1)).toBe(0);
    expect(iadeSatirTutari(0, 2, 0, 0, 1)).toBe(0);
    expect(iadeSatirTutari(1000, 3, 0, 0, 0)).toBe(0);
  });

  it('orantılı indirim: kalemin indirimden sonraki net payı geri verilir', () => {
    // 3 × 5.000 KES, %10 indirim → net 13.500: bir adet 4.500
    expect(iadeSatirTutari(1_350_000, 3, 0, 0, 1, 0)).toBe(450_000);
    expect(iadeSatirTutari(1_350_000, 3, 1, 450_000, 2, 0)).toBe(900_000);
  });

  it('KDV dökümü oran ve vergi kodu başına, KDV dahil tutardan ayrılır', () => {
    const d = iadeKdvDokumu([
      { amount: 11_600, kdvRate: 16, taxCode: 'B' },
      { amount: 5_000, kdvRate: 0, taxCode: 'C' },
      { amount: 11_600, kdvRate: 16, taxCode: 'B' },
      { amount: 0, kdvRate: 0, taxCode: 'A' },
    ]);
    expect(d).toHaveLength(2);
    expect(d.find((r) => r.code === 'B')).toEqual({ rate: 16, code: 'B', gross: 23_200, base: 20_000, kdv: 3_200 });
    expect(d.find((r) => r.code === 'C')).toEqual({ rate: 0, code: 'C', gross: 5_000, base: 5_000, kdv: 0 });
    // Türkiye biçimi (kodsuz) da çalışır
    expect(iadeKdvDokumu([{ amount: 1100, kdvRate: 10 }])).toEqual([{ rate: 10, gross: 1100, base: 1000, kdv: 100 }]);
  });

  it('yolların sınırı: tür başına alınan eksi önceki iadeler, eksiye inmez; fişte olmayan tür yok', () => {
    expect(
      iadeYoluSiniri(
        [
          { methodId: 'n', amount: 5000 },
          { methodId: 'k', amount: 10000 },
          { methodId: 'n', amount: 1000 },
        ],
        [
          { methodId: 'k', amount: 3000 },
          { methodId: 'x', amount: 5 },
          { methodId: 'n', amount: 9000 },
        ],
      ),
    ).toEqual({ n: 0, k: 7000 });
  });

  it('neden, stok durumu, hijyen, süre ve belge numarası', () => {
    expect(varsayilanStokaDoner('kusurlu')).toBe(false);
    expect(varsayilanStokaDoner('beden')).toBe(true);
    expect(hijyenUygun('kusurlu', false)).toBe(true);
    expect(hijyenUygun('kusurlu', true)).toBe(false);
    expect(hijyenUygun('vazgecti', false)).toBe(false);
    expect(iadeSuresi(undefined)).toBe(14);
    expect(iadeSuresi(30)).toBe(30);
    // Geçersiz kayıt varsayılana döner
    expect(iadeSuresi(0)).toBe(14);
    expect(iadeSuresi(9999)).toBe(14);
    expect(iadeSuresi('7')).toBe(14);
    expect(sureDisiMi('2026-12-01', '2026-12-15', 14)).toBe(false);
    expect(sureDisiMi('2026-12-01', '2026-12-16', 14)).toBe(true);
    expect(iadeNo(7)).toBe('R-000007');
  });
});

describe('kapı', () => {
  it('yalnız mağazada ve iade özelliği açıkken; kafede (profilsiz, varsayılan, Kenya kafesi) hiçbir zaman', () => {
    for (const p of [null, VARSAYILAN_PROFIL, profil(KAFE_KE), profil(IADESIZ)]) {
      expect(ekAcik('magazaIade', p)).toBe(false);
      expect(ekranAcik('/iade', p)).toBe(false);
      expect(yetkiAcik('iade.yap', p)).toBe(false);
      expect(yetkiAcik('iade.onay', p)).toBe(false);
    }
    expect(ekAcik('magazaIade', profil(MAGAZA))).toBe(true);
    expect(ekranAcik('/iade', profil(MAGAZA))).toBe(true);
    expect(yetkiAcik('iade.yap', profil(MAGAZA))).toBe(true);
    expect(PROFIL_EKRANLARI['/iade']).toEqual({ ek: 'magazaIade' });
    // Kasiyer iadeyi başlatır, onay yetkilidedir
    expect(ROLE_DEFAULTS.kasiyer).toContain('iade.yap');
    expect(ROLE_DEFAULTS.kasiyer).not.toContain('iade.onay');
    expect(ROLE_DEFAULTS.mudur).toEqual(expect.arrayContaining(['iade.yap', 'iade.onay']));
    expect(ROLE_DEFAULTS.garson).not.toContain('iade.yap');
    // Kafede kişinin etkin yetkilerinden ve rol setlerinden süzülür: yanıtlar ve Uzaktan'a giden setler değişmez
    for (const p of [null, VARSAYILAN_PROFIL, profil(KAFE_KE), profil(IADESIZ)]) {
      expect(ekYetkileriniSuz(ROLE_DEFAULTS.mudur, p)).toEqual(ROLE_DEFAULTS.mudur.filter((x) => !x.startsWith('iade.') && x !== 'etiket.bas'));
    }
    // Etiket basımı kendi özelliğiyle açılır (tests/etiket-kasa.test.ts)
    expect(ekYetkileriniSuz(ROLE_DEFAULTS.mudur, profil(MAGAZA))).toEqual(ROLE_DEFAULTS.mudur.filter((x) => x !== 'etiket.bas'));
    expect(ekYetkileriniSuz(ROLE_DEFAULTS.mudur, profil(ETIKETLI))).toEqual([...ROLE_DEFAULTS.mudur]);
  });

  it('Personel çekmecesinin sayacı kafede iade ve etiket yetkilerini saymaz (ana daldaki "x / y yetki açık")', () => {
    const kasiyer = effectivePermissions('kasiyer', { grant: [], revoke: [] }, {});
    const mudur = effectivePermissions('mudur', { grant: [], revoke: [] }, {});
    for (const p of [null, VARSAYILAN_PROFIL, profil(KAFE_KE), profil(IADESIZ)]) {
      expect(yetkiSayaci(kasiyer, p)).toEqual({ acik: kasiyer.size - 2, toplam: ALL_PERMISSIONS.length - 3 });
      expect(yetkiSayaci(mudur, p)).toEqual({ acik: mudur.size - 3, toplam: ALL_PERMISSIONS.length - 3 });
    }
    expect(yetkiSayaci(mudur, profil(ETIKETLI))).toEqual({ acik: mudur.size, toplam: ALL_PERMISSIONS.length });
    // Çekmece sayacı bu yardımcıdan; ham ALL_PERMISSIONS.length ile değil
    const ekran = src('src/pages/admin/UsersAdmin.tsx');
    expect(ekran).toContain('yetkiSayaci(effective, profil)');
    expect(ekran).not.toContain('{effective.size} / {ALL_PERMISSIONS.length}');
  });

  it('İade ekranı: arama sonucunun ödemeleri kırpılmaz, döküm dar telefonda sütunu korur, fiş günü dile göre', () => {
    const sayfa = src('src/pages/IadePage.tsx');
    expect(sayfa).toContain('data-iade-odemeler');
    expect(sayfa).not.toMatch(/block truncate text-xs text-muted/);
    expect(sayfa).toMatch(/min-w-0 flex-1 basis-44/);
    expect(sayfa).toMatch(/ml-auto flex shrink-0 items-center gap-3" data-iade-adet/);
    expect(sayfa).not.toContain('fmtDateShort');
  });

  it('belgeler: bloğu bilmeyen panelin sahte kasa açığı yazılı, bu kasa sürümü panelin PR\'ından sonra birleşir', () => {
    for (const f of ['docs/kenya/iade-tasarim.md', 'docs/03-ENTEGRASYON.md', 'docs/KALANLAR.md']) {
      const b = src(f).replace(/\s+/g, ' ');
      // Panel ev ve yaşam perakende şubesinde `iade`yi varsayılan açık gönderir: "özellik açılmaz" kuralı tutmaz, sıra tutar
      expect(b, f).toMatch(/kasa sürümü \(0\.58\.0\) panelin `iadeler` PR'ından sonra birleşir/);
      expect(b, f).toMatch(/varsayılan açık gönderir/);
      expect(b, f).not.toMatch(/birleşmeden hiçbir şubede `iade` özelliği açılmaz/);
      expect(b, f).not.toMatch(/expectedCash`'ini zaten okur|beklenen nakdi kasanınkini okur|beklenen nakdi kasanın `expectedCash`'idir/);
    }
  });

  it('İade ekranı kasada "adisyon" ve "masa" demez; metinler sözlükten', () => {
    const sayfa = src('src/pages/IadePage.tsx');
    expect(sayfa).not.toMatch(/[Aa]disyon|[Mm]asa(?!üstü)/);
    const tr = src('shared/dil/tr.ts');
    const iade = tr.split('\n').filter((l) => /^\s+'iade\./.test(l));
    expect(iade.length).toBeGreaterThan(50);
    for (const l of iade) expect(l, l).not.toMatch(/[Aa]disyon|\b[Mm]asa\b/);
  });
});

describe('göç (drizzle/0036_gunler_arasi_iade.sql)', () => {
  it('yalnız ekleme: dört yeni tablo ve dizinleri', () => {
    const sql = src('drizzle/0036_gunler_arasi_iade.sql');
    const komutlar = sql.split('--> statement-breakpoint').map((s) => s.trim().split('\n')[0]!);
    for (const k of komutlar) expect(k).toMatch(/^CREATE (TABLE|INDEX|UNIQUE INDEX) /);
    expect(komutlar.filter((k) => k.startsWith('CREATE TABLE')).map((k) => k.replace(/ \($/, ''))).toEqual([
      'CREATE TABLE `product_no_return`',
      'CREATE TABLE `return_items`',
      'CREATE TABLE `return_payments`',
      'CREATE TABLE `returns`',
    ]);
    expect(sql).not.toMatch(/(^|;|breakpoint)\s*(DROP|ALTER|UPDATE|DELETE|INSERT)\b/im);
  });
});

let h: Harness;
let client: typeof import('../server/db/client');
const fetchSpy = vi.spyOn(globalThis, 'fetch');
beforeAll(async () => {
  h = await startApp();
  client = await import('../server/db/client');
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

describe('mağaza kasasında günler arası iade', () => {
  const ids = { nevresim: '', havlu: '', defter: '', kat: '', kart: '', nakit: '', gun1: '', gun2: '' };
  const fis = { a: {} as OrderDTO, b: {} as OrderDTO, c: {} as OrderDTO, e: {} as OrderDTO, f: {} as OrderDTO };
  let bugun = '';
  let z1Once = '';
  let govde1Once = '';

  async function profiliKur(p: unknown) {
    const { profilHaber } = await import('../server/sync/panel-profil');
    expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
    for (const [who, pin] of Object.entries(PINS)) await h.login(who, pin);
  }
  async function satis(kalemler: [string, number][], odemeler?: (o: OrderDTO) => Promise<void>) {
    const o = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    const k = await h.ok<OrderDTO>('kasa', 'POST', `/orders/${o.id}/items`, { items: kalemler.map(([productId, qty]) => ({ productId, qty })) });
    if (odemeler) await odemeler(k);
    else await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: k.total });
    return h.ok<OrderDTO>('patron', 'GET', `/orders/${o.id}`);
  }
  const say = (table: Parameters<ReturnType<typeof client.db.select>['from']>[0]) => client.db.select().from(table).all().length;
  const hareketler = (ref: string) =>
    client.db
      .select()
      .from(client.schema.stockMoves)
      .all()
      .filter((m) => m.ref === ref)
      .map((m) => [m.productId === ids.nevresim ? 'nevresim' : m.productId === ids.havlu ? 'havlu' : m.productId === ids.defter ? 'defter' : m.productId, m.type, m.qty]);
  const bakiye = (id: string) => client.db.select().from(client.schema.stockBalances).all().find((b) => b.productId === id)?.qty ?? 0;
  const denetim = (action: string) => client.db.select().from(client.schema.auditLog).all().filter((a) => a.action === action);
  const kullanici = (ad: string) => client.db.select().from(client.schema.users).all().find((u) => u.name === ad)!.id;
  const dokum = (id: string, kim = 'kasa') => h.ok<IadeSiparisDTO>(kim, 'GET', `/iade/siparis/${id}`);
  const satir = (d: IadeSiparisDTO, productId: string) => d.lines.find((l) => l.productId === productId && !l.blocked)!;
  const xOzet = async () => (await h.ok<{ summary: ZSummary }>('mudur', 'GET', '/cash/day')).summary;

  beforeAll(async () => {
    // İade özelliği kapalı mağaza: uçlar "açık değil" der, hiçbir şey okunmaz
    await profiliKur(IADESIZ);
    const kapali = await h.call<{ code: string }>('patron', 'POST', '/iade/ara', { q: '1' });
    expect([kapali.status, kapali.json.code]).toEqual([403, 'profil_kapali']);
    await profiliKur(MAGAZA);
    ids.kat = client.db.select().from(client.schema.categories).all().find((c) => !c.extSource)!.id;
    const yeni = async (body: Record<string, unknown>) => (await h.ok<{ id: string }>('patron', 'POST', '/admin/products', { categoryId: ids.kat, kdvRate: 16, ...body })).id;
    ids.nevresim = await yeni({ name: 'Nevresim takımı Bej', price: 500000, barcode: '6001234567890', sku: 'NV-BEJ' });
    ids.havlu = await yeni({ name: 'Havlu Gri', price: 120000, barcode: '6001234567906', sku: 'HV-GRI' });
    ids.defter = await yeni({ name: 'Defter', price: 30000, kdvRate: 0, taxCode: 'C' });
    ids.kart = (await h.ok<{ id: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Card', kind: 'kart', zField: 'card', reference: 'zorunlu' })).id;
    ids.nakit = h.boot.paymentMethods.find((m) => m.kind === 'nakit')!.id;

    // 1. gün: A (üç oran, %10 indirim, nakit + kart), B (ikram ve iptal kalem), C (hijyen), E (yarış), F (online)
    bugun = businessDate(Date.now());
    ids.gun1 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: 0 })).id;
    fis.a = await satis(
      [
        [ids.nevresim, 3],
        [ids.havlu, 2],
        [ids.defter, 1],
      ],
      async (o) => {
        await h.ok('mudur', 'POST', `/orders/${o.id}/discount`, { type: 'percent', value: 10, reason: 'Kampanya' });
        const d = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
        await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: 593000 });
        await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.kart, amount: d.total - 593000, reference: 'AUTH77' });
      },
    );
    fis.b = await satis(
      [
        [ids.nevresim, 1],
        [ids.havlu, 2],
        [ids.defter, 1],
      ],
      async (o) => {
        const havlu = o.items.find((i) => i.productId === ids.havlu)!;
        const defter = o.items.find((i) => i.productId === ids.defter)!;
        await h.ok('mudur', 'POST', `/orders/${o.id}/items/${havlu.id}/comp`, { qty: 1, reason: 'Hediye' });
        await h.ok('mudur', 'POST', `/orders/${o.id}/items/${defter.id}/void`, { qty: 1, reason: 'Yanlış giriş' });
        const d = await h.ok<OrderDTO>('kasa', 'GET', `/orders/${o.id}`);
        await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.nakit, amount: d.total });
      },
    );
    fis.c = await satis([[ids.havlu, 2]]);
    fis.e = await satis([[ids.defter, 1]]);
    fis.f = await satis([[ids.defter, 1]]);
    client.db.update(client.schema.orders).set({ source: 'laffogato', extPaid: true }).where(eq(client.schema.orders.id, fis.f.id)).run();
    const x1 = await xOzet();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x1.expectedCash });
    await new Promise((r) => setTimeout(r, 200));
    // 1. gün üç gün öncesinin iş günü olur (gövdenin tarihi de)
    const eski = client.db.select().from(client.schema.businessDays).all().find((d) => d.id === ids.gun1)!;
    const dun = addDays(bugun, -3);
    client.db.update(client.schema.businessDays).set({ date: dun }).where(eq(client.schema.businessDays.id, ids.gun1)).run();
    for (const r of client.db.select().from(client.schema.outbox).all().filter((o) => o.dedupeKey === `gun:${eski.date}`)) {
      client.db.update(client.schema.outbox).set({ dedupeKey: `gun:${dun}`, payload: { ...(r.payload as Record<string, unknown>), date: dun } }).where(eq(client.schema.outbox.id, r.id)).run();
    }
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    z1Once = JSON.stringify(await h.ok('patron', 'GET', `/cash/days/${ids.gun1}`));
    govde1Once = JSON.stringify(buildDayPayload(ids.gun1));
    ids.gun2 = (await h.ok<{ id: string }>('kasa', 'POST', '/cash/day/open', { openingCash: x1.expectedCash })).id;
    fetchSpy.mockClear();
  }, 120_000);

  it('önceden kaydedilmiş rol setleri iade yetkilerini yalnız mağazada bir kez alır; kafede kayıtlı ayar değişmez', async () => {
    const { getSettings, setSyncState, getSyncState, updateSettings, upgradeRoleSets } = await import('../server/lib/settings');
    const onceki = getSettings().rolePermissions;
    const kasiyer = ROLE_DEFAULTS.kasiyer.filter((p) => p !== 'iade.yap');
    const mudur = ROLE_DEFAULTS.mudur.filter((p) => p !== 'iade.onay');
    try {
      updateSettings({ rolePermissions: { kasiyer, mudur } });
      setSyncState('rol-yetki-eklemeleri', ['siparis.odenmez']);
      // Kafe (ya da iadesiz mağaza) profili: kayıtlı setler aynı kalır, iade yetkileri "yapıldı" sayılmaz; ayar ve
      // senkron satırları (değer ve güncelleme anı) bayt bayt aynı: hiçbir şey yazılmaz
      const { db, schema } = client;
      const satirlar = () => JSON.stringify([db.select().from(schema.settings).all(), db.select().from(schema.syncState).all()]);
      const ham = satirlar();
      for (const p of [VARSAYILAN_PROFIL, profil(KAFE_KE), profil(IADESIZ)]) {
        upgradeRoleSets(p);
        expect(getSettings().rolePermissions).toEqual({ kasiyer, mudur });
        expect(satirlar()).toBe(ham);
      }
      expect(getSyncState<string[]>('rol-yetki-eklemeleri')).toEqual(['siparis.odenmez']);
      // Mağaza: kasiyer başlatmayı, müdür onayı alır; kasiyere onay eklenmez
      upgradeRoleSets(profil(MAGAZA));
      expect(getSettings().rolePermissions.kasiyer).toEqual([...kasiyer, 'iade.yap']);
      expect(getSettings().rolePermissions.mudur).toEqual([...mudur, 'iade.onay']);
      expect(getSyncState<string[]>('rol-yetki-eklemeleri')).toEqual(expect.arrayContaining(['iade.yap', 'iade.onay']));
      // Patron sonra kaldırırsa geri gelmez
      updateSettings({ rolePermissions: { kasiyer, mudur } });
      upgradeRoleSets(profil(MAGAZA));
      expect(getSettings().rolePermissions).toEqual({ kasiyer, mudur });
      // Profil uygulanınca (panelden; gün kapalıyken, burada gün açık) yeniden denenir: para biçiminden sonra
      const pp = src('server/sync/panel-profil.ts');
      expect(pp).toMatch(/function ekYetkileriniEkle\(\) \{\n\s+upgradeRoleSets\(\);/);
      expect(pp).toContain("if (sonuc === 'uygulandi') paraProfiliniKur();\n  if (sonuc === 'uygulandi') ekYetkileriniEkle();");
      expect(pp).toContain('if (uygulandi) paraProfiliniKur();\n  if (uygulandi) ekYetkileriniEkle();');
    } finally {
      updateSettings({ rolePermissions: onceki });
    }
  });

  it('fişi bul: fiş no, işlem kodu, tarih ve tutar; bugünün, online ve kapsam dışı fiş çıkmaz', async () => {
    const ara = async (body: Record<string, unknown>, kim = 'kasa') => (await h.ok<{ rows: IadeAramaSatiri[] }>(kim, 'POST', '/iade/ara', body)).rows;
    const noIle = await ara({ q: String(fis.a.no) });
    expect(noIle.map((r) => r.orderId)).toEqual([fis.a.id]);
    expect(noIle[0]).toMatchObject({ orderNo: fis.a.no, date: addDays(bugun, -3), total: fis.a.total, returned: 0, late: false });
    expect(noIle[0]!.payments.map((p) => p.reference)).toEqual(expect.arrayContaining(['AUTH77']));
    expect((await ara({ q: 'auth77' })).map((r) => r.orderId)).toEqual([fis.a.id]);
    expect(await ara({ q: 'YOK999' })).toEqual([]);
    const hepsi = await ara({ from: addDays(bugun, -5), to: addDays(bugun, -1) });
    expect(hepsi.map((r) => r.orderId).sort()).toEqual([fis.a.id, fis.b.id, fis.c.id, fis.e.id].sort());
    expect(await ara({ to: addDays(bugun, -4) })).toEqual([]);
    expect((await ara({ min: fis.a.total, max: fis.a.total })).map((r) => r.orderId)).toEqual([fis.a.id]);
    // Bugünün fişi burada aranmaz, dökümü de açılmaz
    const g = await satis([[ids.havlu, 1]]);
    expect((await ara({ q: String(g.no) })).map((r) => r.orderId)).not.toContain(g.id);
    const bugunku = await h.call<{ code: string }>('kasa', 'GET', `/iade/siparis/${g.id}`);
    expect([bugunku.status, bugunku.json.code]).toEqual([409, 'iade_bugun']);
    const online = await h.call<{ code: string }>('kasa', 'GET', `/iade/siparis/${fis.f.id}`);
    expect([online.status, online.json.code]).toEqual([409, 'iade_uygun_degil']);
    // Yetkisiz rol
    expect((await h.call('garson', 'POST', '/iade/ara', { q: '1' })).status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('bugünün fişi (KS14): aramada "bulunamadı" yerine ayrı listede (Siparişler › kapananlara); yazma yine 409, eşleşmeyince yanıt eskisi gibi', async () => {
    type Yanit = { rows: IadeAramaSatiri[]; todayRows?: IadeBugunSatiri[] };
    // Ödemeleri görebilen kullanıcı (kasa rakamları açık); kör kasiyerin yanıtı aşağıda
    const ara = async (body: Record<string, unknown>) => (await h.call<Yanit>('mudur', 'POST', '/iade/ara', body)).json;
    // Bugünün nakit ve kodlu kart satışı; açık satış ve sitede ödenmiş satış listeye girmez
    const g = await satis([[ids.havlu, 1]]);
    const k = await satis([[ids.defter, 2]], async (o) => {
      await h.ok('kasa', 'POST', `/orders/${o.id}/payments`, { methodId: ids.kart, amount: o.total, reference: 'BUGUN55' });
    });
    const acik = await h.ok<OrderDTO>('kasa', 'POST', '/orders', { type: 'tezgah' });
    await h.ok('kasa', 'POST', `/orders/${acik.id}/items`, { items: [{ productId: ids.defter, qty: 1 }] });
    const online = await satis([[ids.defter, 1]]);
    client.db.update(client.schema.orders).set({ source: 'laffogato', extPaid: true }).where(eq(client.schema.orders.id, online.id)).run();

    const noIle = await ara({ q: String(g.no) });
    expect(noIle.rows.map((r) => r.orderId)).not.toContain(g.id);
    expect(noIle.todayRows).toEqual([{ orderId: g.id, orderNo: g.no, closedAt: g.closedAt, total: g.total, payments: [{ name: g.payments[0]!.methodName, amount: g.total, reference: null }] }]);
    // "#" ile de; işlem koduyla (küçük harf, baştan)
    expect((await ara({ q: `#${g.no}` })).todayRows?.map((r) => r.orderId)).toEqual([g.id]);
    const kodla = await ara({ q: 'bugun5' });
    expect(kodla.rows).toEqual([]);
    expect(kodla.todayRows?.map((r) => [r.orderId, r.payments.map((p) => p.reference)])).toEqual([[k.id, ['BUGUN55']]]);
    // Açık ve online satış yok
    expect((await ara({ q: String(acik.no) })).todayRows?.map((r) => r.orderId) ?? []).not.toContain(acik.id);
    expect((await ara({ q: String(online.no) })).todayRows?.map((r) => r.orderId) ?? []).not.toContain(online.id);
    // Süzgeçler: tarih aralığı bugünü dışarıda bırakırsa ya da tutar tutmazsa yok; aramasız (yalnız süzgeç) liste yok
    expect('todayRows' in (await ara({ q: String(g.no), to: addDays(bugun, -1) }))).toBe(false);
    expect('todayRows' in (await ara({ q: String(g.no), min: g.total + 100 }))).toBe(false);
    expect((await ara({ q: String(g.no), from: bugun, to: bugun, min: g.total, max: g.total })).todayRows?.map((r) => r.orderId)).toEqual([g.id]);
    expect('todayRows' in (await ara({ from: addDays(bugun, -5) }))).toBe(false);
    // Kör kasa (AGENTS kural 3): kasa rakamlarını görmeyen kasiyere bugünün fişi ödemesiz gelir; numarayla tek tek arayıp
    // günün nakit satışlarını toplayamasın (Kapanan listesi `methods: []`, döküm `paymentsHidden` ile aynı)
    const kor = async (body: Record<string, unknown>) => (await h.call<Yanit>('kasa', 'POST', '/iade/ara', body)).json;
    expect((await h.ok<{ paymentsHidden: boolean }>('kasa', 'GET', `/history/orders/${g.id}`)).paymentsHidden).toBe(true);
    expect((await kor({ q: String(g.no) })).todayRows).toEqual([{ orderId: g.id, orderNo: g.no, closedAt: g.closedAt, total: g.total, payments: [] }]);
    expect((await kor({ q: 'bugun5' })).todayRows?.map((r) => [r.orderId, r.payments])).toEqual([[k.id, []]]);
    // Eşleşen bugünkü fiş yoksa yanıt eskisiyle aynı: yalnız `rows`
    const yok = await h.call('kasa', 'POST', '/iade/ara', { q: 'YOK999' });
    expect(JSON.stringify(yok.json)).toBe('{"rows":[]}');
    // Yazma ve döküm yine 409 `iade_bugun`
    const yaz = await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: g.id, lines: [{ itemId: g.items[0]!.id, qty: 1 }], reason: 'vazgecti', payments: [{ methodId: ids.nakit, amount: g.total }], approverPin: PINS.mudur });
    expect([yaz.status, yaz.json.code]).toEqual([409, 'iade_bugun']);
    // Açık ve online satış sonraki testleri etkilemesin (online siparişli gün silinmez)
    await h.ok('mudur', 'POST', `/orders/${acik.id}/cancel`, { reason: 'Test' });
    client.db.update(client.schema.orders).set({ source: 'pos', extPaid: false }).where(eq(client.schema.orders.id, online.id)).run();
  });

  it('döküm: kalemin net payı (indirim dağıtılmış), ikram ve iptal kalem kapalı, yollar ve sınırları', async () => {
    const d = await dokum(fis.a.id);
    expect(d.late).toBe(false);
    expect(d.lines.reduce((a, l) => a + l.net, 0)).toBe(fis.a.total);
    const nev = satir(d, ids.nevresim);
    expect(nev.net).toBe(1_350_000);
    expect(satir(d, ids.defter)).toMatchObject({ kdvRate: 0, taxCode: 'C', net: 27_000 });
    expect(d.ways.map((w) => [w.methodId, w.paid, w.left, w.reference])).toEqual(
      expect.arrayContaining([
        [ids.nakit, 593000, 593000, null],
        [ids.kart, fis.a.total - 593000, fis.a.total - 593000, 'zorunlu'],
      ]),
    );
    const b = await dokum(fis.b.id);
    expect(b.lines.map((l) => l.blocked).sort()).toEqual(['ikram', 'iptal', null, null].sort());
    const ikram = b.lines.find((l) => l.blocked === 'ikram')!;
    const iptal = b.lines.find((l) => l.blocked === 'iptal')!;
    const nakit = [{ methodId: ids.nakit, amount: 100 }];
    for (const l of [ikram, iptal]) {
      const r = await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.b.id, lines: [{ itemId: l.itemId, qty: 1 }], reason: 'vazgecti', payments: nakit, approverPin: PINS.mudur });
      expect([r.status, r.json.code]).toEqual([409, 'refund_item']);
    }
  });

  it("yetki: kasiyer başlatır, yetkili PIN'i onaylar; onaysız ve hatalı PIN hiçbir şey yazmaz", async () => {
    const d = await dokum(fis.a.id);
    const nev = satir(d, ids.nevresim);
    const govde = { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 1 }], reason: 'beden', payments: [{ methodId: ids.nakit, amount: 450000 }], expectTotal: 450000 };
    const onaysiz = await h.call<{ code: string; permission: string; konu: string }>('kasa', 'POST', '/iade', govde);
    expect(onaysiz.status).toBe(403);
    expect(onaysiz.json).toMatchObject({ code: 'approval_required', permission: 'iade.onay', konu: 'iade.onayKonusu' });
    const hatali = await h.call('kasa', 'POST', '/iade', { ...govde, approverPin: '0000' });
    expect(hatali.status).toBe(403);
    expect(say(client.schema.returns)).toBe(0);
    expect(hareketler(fis.a.id).filter((m) => m[1] !== 'satis')).toEqual([]);
    // Ayar ve hijyen işareti kasiyere kapalı
    expect((await h.call('kasa', 'PUT', '/iade/ayar', { sureGun: 30 })).status).toBe(403);
    expect((await h.call('kasa', 'PUT', `/iade/hijyen/${ids.havlu}`, { noReturn: true })).status).toBe(403);
  });

  it('kısmi iade: aynı kalem iki kez, satılanı aşamaz; tutar son iadede kapanır; stok satılabilir ve hasarlı; denetime yazılır', async () => {
    const x0 = await xOzet();
    // İadesiz günde patron panelinin canlı özetinde iade alanı yok (KS24: özet aynı kalır)
    expect(await h.ok('patron', 'GET', '/reports/patron')).not.toHaveProperty('iadeler');
    const b0 = { n: bakiye(ids.nevresim), d: bakiye(ids.defter) };
    const d = await dokum(fis.a.id);
    const nev = satir(d, ids.nevresim);
    const def = satir(d, ids.defter);
    const r1 = await h.ok<IadeBelgesiDTO>('kasa', 'POST', '/iade', {
      orderId: fis.a.id,
      lines: [
        { itemId: nev.itemId, qty: 1 },
        { itemId: def.itemId, qty: 1, restock: false },
      ],
      reason: 'beden',
      note: 'Rengi uymadı',
      buyerName: 'Wanjiru',
      buyerPhone: '+254700000001',
      payments: [{ methodId: ids.nakit, amount: 477000 }],
      expectTotal: 477000,
      requestId: 'iade-istek-1',
      approverPin: PINS.mudur,
    });
    expect(r1).toMatchObject({ no: 1, orderId: fis.a.id, orderNo: fis.a.no, originalDate: addDays(bugun, -3), total: 477000, late: false, training: true, reason: 'beden', userName: 'Kasa', approverName: 'Müdür' });
    expect(r1.lines.map((l) => [l.name, l.qty, l.amount, l.restock])).toEqual([
      ['Nevresim takımı Bej', 1, 450000, true],
      ['Defter', 1, 27000, false],
    ]);
    expect(r1.kdv.find((k) => k.code === 'C')).toMatchObject({ rate: 0, gross: 27000, kdv: 0 });
    expect(r1.kdv.find((k) => k.code === 'B')).toMatchObject({ rate: 16, gross: 450000 });
    // Aynı istek yeniden: ikinci belge yok
    const ayni = { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 1 }, { itemId: def.itemId, qty: 1, restock: false }], reason: 'beden', payments: [{ methodId: ids.nakit, amount: 477000 }], requestId: 'iade-istek-1', approverPin: PINS.mudur };
    expect((await h.ok<IadeBelgesiDTO>('kasa', 'POST', '/iade', ayni)).id).toBe(r1.id);
    // Aynı kimlikle başka satır ya da yol: ilk belge "yapıldı" diye dönmez, nasıl yazıldığı söylenir
    for (const over of [{ lines: [ayni.lines[0]] }, { payments: [{ methodId: ids.nakit, amount: 400000 }, { methodId: ids.kart, amount: 77000, reference: 'RFND00' }] }]) {
      const r = await h.call<{ code: string; error: string }>('kasa', 'POST', '/iade', { ...ayni, ...over });
      expect([r.status, r.json.code]).toEqual([409, 'request_reused']);
      expect(r.json.error).toMatch(/R-000001.*4[.,]770/);
    }
    expect(say(client.schema.returns)).toBe(1);
    // Stok: satılabilir "iade" +1; hasarlı "iade" +1 ve "iade_hasarli" −1 (bakiye yerinde)
    expect(hareketler(r1.id)).toEqual([
      ['nevresim', 'iade', 1],
      ['defter', 'iade', 1],
      ['defter', 'iade_hasarli', -1],
    ]);
    expect(bakiye(ids.nevresim)).toBe(b0.n + 1);
    expect(bakiye(ids.defter)).toBe(b0.d);
    // Kalan iki nevresim; üç istenirse 409; ikisi kalan tutarı kapatır
    const d2 = await dokum(fis.a.id);
    expect(satir(d2, ids.nevresim)).toMatchObject({ returnedQty: 1, returnedAmount: 450000 });
    const fazla = await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 3 }], reason: 'beden', payments: [{ methodId: ids.nakit, amount: 100 }], approverPin: PINS.mudur });
    expect([fazla.status, fazla.json.code]).toEqual([409, 'iade_adet']);
    // Ekranın gördüğü tutar tutmazsa (başka iade araya girdi) 409
    const degisti = await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 2 }], reason: 'vazgecti', payments: [{ methodId: ids.kart, amount: 900000, reference: 'RFND01' }], expectTotal: 899900, approverPin: PINS.mudur });
    expect([degisti.status, degisti.json.code]).toEqual([409, 'iade_degisti']);
    // Yollar: kartın işlem kodu zorunlu; toplam iade tutarına eşit; fişte olmayan tür yok; sınır aşılmaz
    const yol = (payments: unknown[]) => h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 2 }], reason: 'vazgecti', payments, approverPin: PINS.mudur });
    expect((await yol([{ methodId: ids.kart, amount: 900000 }])).json.code).toBe('reference_required');
    expect((await yol([{ methodId: ids.kart, amount: 900000, reference: 'x' }])).json.code).toBe('reference_format');
    expect((await yol([{ methodId: ids.kart, amount: 800000, reference: 'RFND01' }])).json.code).toBe('iade_yolu_toplam');
    const mpesa = h.boot.paymentMethods.find((m) => m.id !== ids.nakit && m.id !== ids.kart && m.kind !== 'cari')!;
    expect((await yol([{ methodId: mpesa.id, amount: 900000 }])).json.code).toBe('iade_yolu');
    expect((await yol([{ methodId: ids.nakit, amount: 900000 }])).json.code).toBe('iade_yolu_siniri');
    // "Diğer" nedeni açıklamasız olmaz
    expect((await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 2 }], reason: 'diger', payments: [{ methodId: ids.kart, amount: 900000, reference: 'RFND01' }], approverPin: PINS.mudur })).json.code).toBe('note_required');
    expect(say(client.schema.returns)).toBe(1);
    const r2 = await h.ok<IadeBelgesiDTO>('kasa', 'POST', '/iade', { orderId: fis.a.id, lines: [{ itemId: nev.itemId, qty: 2 }], reason: 'vazgecti', payments: [{ methodId: ids.kart, amount: 900000, reference: 'rfnd 01' }], expectTotal: 900000, approverPin: PINS.mudur });
    expect(r2).toMatchObject({ no: 2, total: 900000 });
    expect(r2.payments).toEqual([{ methodId: ids.kart, name: 'Card', kind: 'kart', amount: 900000, reference: 'RFND01' }]);
    const d3 = await dokum(fis.a.id);
    expect(satir(d3, ids.nevresim)).toMatchObject({ returnedQty: 3, returnedAmount: 1_350_000 });
    expect(d3.ways.find((w) => w.methodId === ids.kart)!.left).toBe(fis.a.total - 593000 - 900000);
    expect(d3.ways.find((w) => w.methodId === ids.nakit)!.left).toBe(593000 - 477000);
    expect(d3.returns.map((r) => r.no)).toEqual([1, 2]);
    // Denetim: yapan ve onaylayan; alıcının adı ve telefonu denetime gitmez
    const kayit = denetim('iade.yap');
    expect(kayit).toHaveLength(2);
    expect(kayit[0]).toMatchObject({ userId: kullanici('Kasa'), approverId: kullanici('Müdür'), orderId: fis.a.id, entity: 'return', entityId: r1.id, amount: 477000, severity: 'info' });
    expect(JSON.stringify(kayit)).not.toMatch(/Wanjiru|254700000001/);
    // Beklenen nakit nakit iade kadar düşer; bugünün cirosu ve ödemeleri değişmez
    const x1 = await xOzet();
    expect(x1.expectedCash).toBe(x0.expectedCash - 477000);
    expect([x1.netSales, x1.gross, x1.payments, x1.kdv]).toEqual([x0.netSales, x0.gross, x0.payments, x0.kdv]);
    expect(x1.oncekiGunIadeleri).toMatchObject({ count: 2, total: 1_377_000, cash: 477000 });
  });

  it('eşzamanlı iki iade aynı son adedi alamaz', async () => {
    const d = await dokum(fis.e.id);
    const def = satir(d, ids.defter);
    const govde = (n: number) => ({ orderId: fis.e.id, lines: [{ itemId: def.itemId, qty: 1 }], reason: 'vazgecti', payments: [{ methodId: ids.nakit, amount: def.net }], requestId: `yaris-${n}-0000`, approverPin: PINS.mudur });
    const [r1, r2] = await Promise.all([h.call<{ code?: string }>('kasa', 'POST', '/iade', govde(1)), h.call<{ code?: string }>('mudur', 'POST', '/iade', govde(2))]);
    expect([r1.status, r2.status].sort()).toEqual([200, 409]);
    expect([r1.json.code, r2.json.code]).toContain('iade_adet');
    expect(client.db.select().from(client.schema.returns).all().filter((r) => r.orderId === fis.e.id)).toHaveLength(1);
  });

  it('aynı kalem iki satırda farklı stok durumuyla gelirse 400; hiçbir şey yazılmaz', async () => {
    const once = { iade: say(client.schema.returns), stok: say(client.schema.stockMoves) };
    const hav = satir(await dokum(fis.c.id), ids.havlu);
    for (const lines of [
      [
        { itemId: hav.itemId, qty: 1, restock: true },
        { itemId: hav.itemId, qty: 1, restock: false },
      ],
      [
        { itemId: hav.itemId, qty: 1, restock: false },
        { itemId: hav.itemId, qty: 1, restock: true },
      ],
    ]) {
      const r = await h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.c.id, lines, reason: 'beden', payments: [{ methodId: ids.nakit, amount: 240000 }], approverPin: PINS.mudur });
      expect([r.status, r.json.code]).toEqual([400, 'iade_stok_durumu']);
    }
    expect({ iade: say(client.schema.returns), stok: say(client.schema.stockMoves) }).toEqual(once);
  });

  it('hijyen: işaretli ürün yalnız kusurlu ve hasarlı olarak geri alınır; işaret ve iade denetime yazılır', async () => {
    expect((await h.ok<{ productIds: string[] }>('patron', 'GET', '/iade/hijyen')).productIds).toEqual([]);
    await h.ok('patron', 'PUT', `/iade/hijyen/${ids.havlu}`, { noReturn: true });
    expect((await h.ok<{ productIds: string[] }>('patron', 'GET', '/iade/hijyen')).productIds).toEqual([ids.havlu]);
    expect(denetim('iade.hijyen_isareti')).toHaveLength(1);
    const d = await dokum(fis.c.id);
    const hav = satir(d, ids.havlu);
    expect(hav.noReturn).toBe(true);
    const iste = (reason: string, restock: boolean) => h.call<{ code: string }>('kasa', 'POST', '/iade', { orderId: fis.c.id, lines: [{ itemId: hav.itemId, qty: 1, restock }], reason, payments: [{ methodId: ids.nakit, amount: 120000 }], approverPin: PINS.mudur });
    const beden = await iste('beden', true);
    expect([beden.status, beden.json.code]).toEqual([422, 'iade_hijyen']);
    expect((await iste('kusurlu', true)).json.code).toBe('iade_hijyen');
    const ok = await iste('kusurlu', false);
    expect(ok.status).toBe(200);
    const uyari = denetim('iade.hijyen');
    expect(uyari).toHaveLength(1);
    expect(uyari[0]!.severity).toBe('uyari');
    // Ürün yükü ve ürün kaydı değişmez: işaret ayrı tabloda
    const urunler = (await h.acilis<{ products: Record<string, unknown>[] }>('patron')).products;
    for (const u of urunler) expect(u).not.toHaveProperty('noReturn');
  });

  it('süre: dışındaki fiş aranmaz ve iadesi yetkili onayıyla, "süre dışı" denetim uyarısıyla', async () => {
    await h.ok('patron', 'PUT', '/iade/ayar', { sureGun: 2 });
    expect(await h.ok('patron', 'GET', '/iade/ayar')).toEqual({ sureGun: 2 });
    expect(denetim('iade.ayar')).toHaveLength(1);
    expect((await h.ok<{ rows: unknown[] }>('kasa', 'POST', '/iade/ara', { q: String(fis.b.no) })).rows).toEqual([]);
    const onaysiz = await h.call<{ code: string; konu: string }>('kasa', 'POST', '/iade/ara', { q: String(fis.b.no), sureDisi: true });
    expect(onaysiz.json).toMatchObject({ code: 'approval_required', konu: 'iade.sureDisiKonusu' });
    const bulunan = await h.ok<{ rows: IadeAramaSatiri[] }>('kasa', 'POST', '/iade/ara', { q: String(fis.b.no), sureDisi: true, approverPin: PINS.mudur });
    expect(bulunan.rows.map((r) => [r.orderId, r.late])).toEqual([[fis.b.id, true]]);
    const d = await dokum(fis.b.id);
    expect(d).toMatchObject({ late: true, sureGun: 2 });
    const nev = satir(d, ids.nevresim);
    const govde = { orderId: fis.b.id, lines: [{ itemId: nev.itemId, qty: 1 }], reason: 'kusurlu', payments: [{ methodId: ids.nakit, amount: nev.net }], approverPin: PINS.mudur };
    const sureDisi = await h.call<{ code: string }>('kasa', 'POST', '/iade', govde);
    expect([sureDisi.status, sureDisi.json.code]).toEqual([409, 'iade_sure_disi']);
    const r = await h.ok<IadeBelgesiDTO>('kasa', 'POST', '/iade', { ...govde, sureDisi: true });
    expect(r.late).toBe(true);
    expect(r.lines[0]!.restock).toBe(false);
    expect(denetim('iade.sure_disi')).toHaveLength(1);
    expect(denetim('iade.sure_disi')[0]).toMatchObject({ severity: 'uyari', approverId: kullanici('Müdür') });
    await h.ok('patron', 'PUT', '/iade/ayar', { sureGun: 14 });
  });

  it('işlemin ortasında hata: belge, stok, sayaç ve denetim yazılmaz', async () => {
    const once = { iade: say(client.schema.returns), satir: say(client.schema.returnItems), yol: say(client.schema.returnPayments), stok: say(client.schema.stockMoves), denetim: say(client.schema.auditLog) };
    const sayac = client.db.select().from(client.schema.syncState).all().find((s) => s.key === 'iade.no')?.value;
    const d = await dokum(fis.c.id);
    const hav = d.lines.find((l) => l.productId === ids.havlu && l.returnedQty < l.qty)!;
    client.db.run(sql.raw("CREATE TRIGGER iade_bozuk BEFORE INSERT ON return_payments BEGIN SELECT RAISE(ABORT, 'iade bozuk'); END"));
    try {
      const r = await h.call('kasa', 'POST', '/iade', { orderId: fis.c.id, lines: [{ itemId: hav.itemId, qty: 1, restock: false }], reason: 'kusurlu', payments: [{ methodId: ids.nakit, amount: 120000 }], approverPin: PINS.mudur });
      expect(r.status).toBe(500);
    } finally {
      client.db.run(sql.raw('DROP TRIGGER iade_bozuk'));
    }
    expect({ iade: say(client.schema.returns), satir: say(client.schema.returnItems), yol: say(client.schema.returnPayments), stok: say(client.schema.stockMoves), denetim: say(client.schema.auditLog) }).toEqual(once);
    expect(client.db.select().from(client.schema.syncState).all().find((s) => s.key === 'iade.no')?.value).toEqual(sayac);
  });

  it('eğitim ayrımı: gerçek kipte deneme gününün fişi iade edilmez', async () => {
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ liveSince: Date.now() });
    try {
      const r = await h.call<{ code: string }>('kasa', 'GET', `/iade/siparis/${fis.a.id}`);
      expect([r.status, r.json.code]).toEqual([409, 'iade_uygun_degil']);
      expect((await h.ok<{ rows: unknown[] }>('kasa', 'POST', '/iade/ara', { q: String(fis.a.no) })).rows).toEqual([]);
    } finally {
      updateSettings({ liveSince: null });
    }
  });

  it("asıl günün Z'si ve gövdesi değişmez; bugünün Z'sinde ve gün yükünde önceki gün iadeleri bloğu", async () => {
    const { buildDayPayload } = await import('../server/sync/lafmaliyet');
    expect(JSON.stringify(await h.ok('patron', 'GET', `/cash/days/${ids.gun1}`))).toBe(z1Once);
    expect(JSON.stringify(buildDayPayload(ids.gun1))).toBe(govde1Once);
    const bugunku = await h.ok<{ rows: IadeBelgesiDTO[] }>('kasa', 'GET', '/iade/bugun');
    expect(bugunku.rows.map((r) => r.no)).toEqual([5, 4, 3, 2, 1]);
    const belge = await h.ok<IadeBelgesiDTO>('kasa', 'GET', `/iade/${bugunku.rows[4]!.id}`);
    expect(belge.buyerName).toBe('Wanjiru');

    // Patron paneli ve Uzaktan'ın canlı özeti (KS24, KP-11/6): önceki gün iadeleri ayrı alan, ciro değişmez
    type Canli = { netSales: number; iadeler?: { count: number; total: number }; lastClose?: { iadeler?: unknown } | null };
    const iadeToplami = bugunku.rows.reduce((a, r) => a + r.total, 0);
    const canli = await h.ok<Canli>('patron', 'GET', '/reports/patron');
    expect(canli.iadeler).toEqual({ count: 5, total: iadeToplami });
    expect(canli.netSales).toBe((await xOzet()).netSales);
    const { buildSnapshot, lastCloseCard } = await import('../server/sync/cloud');
    expect((buildSnapshot().patron as Canli).iadeler).toEqual({ count: 5, total: iadeToplami });

    const x = await xOzet();
    await h.ok('mudur', 'POST', '/cash/day/close', { countedCash: x.expectedCash });
    await new Promise((r) => setTimeout(r, 200));
    const z2 = await h.ok<{ summary: ZSummary; lafmaliyet: Record<string, unknown> }>('patron', 'GET', `/cash/days/${ids.gun2}`);
    const blok = z2.summary.oncekiGunIadeleri!;
    // Uzaktan'ın son gün sonu kartı ve gün kapandıktan sonraki canlı özet: tutar Z'nin bloğuyla eşit
    expect(lastCloseCard()!.iadeler).toEqual({ count: blok.count, total: blok.total });
    const kapali = buildSnapshot().patron as Canli;
    expect(kapali.lastClose!.iadeler).toEqual({ count: 5, total: blok.total });
    expect(kapali.iadeler).toEqual({ count: 5, total: blok.total });
    expect(blok.total).toBe(iadeToplami);
    const toplam = bugunku.rows.reduce((a, r) => a + r.total, 0);
    const nakit = bugunku.rows.flatMap((r) => r.payments).filter((p) => p.methodId === ids.nakit).reduce((a, p) => a + p.amount, 0);
    expect(blok).toMatchObject({ count: 5, total: toplam, cash: nakit });
    expect(blok.payments.reduce((a, p) => a + p.amount, 0)).toBe(toplam);
    expect(blok.kdv.reduce((a, k) => a + k.gross, 0)).toBe(toplam);
    expect(blok.docs.map((d) => [d.no, d.orderNo, d.originalDate])).toContainEqual([1, fis.a.no, addDays(bugun, -3)]);
    expect(z2.summary.cashDiff).toBe(0);
    // Panelin alanı: "satış dışında giren" nakit iadeyle bozulmaz
    expect(z2.lafmaliyet.cash_in).toBe(0);

    const govde = buildDayPayload(ids.gun2) as Record<string, unknown> & { iadeler: Record<string, unknown> & { docs: Record<string, unknown>[] } };
    expect(govde.iadeler).toMatchObject({ count: 5, total: toplam / 100, cash: nakit / 100 });
    expect(govde.iadeler.docs[0]).toMatchObject({ no: 'R-000001', originalDate: addDays(bugun, -3), reason: 'beden', late: false, total: 4770 });
    expect(JSON.stringify(govde.iadeler)).not.toMatch(/Wanjiru|254700000001|Kasa|Müdür/);
    const metin = (await h.ok<{ text: string }>('patron', 'GET', `/cash/days/${ids.gun2}/whatsapp`)).text;
    // Kenya mağazasının metni İngilizce (M-K2): ödeme satırları türün adıyla, "Diğer" yok
    expect(metin).toContain('Cash refund for a sale on an earlier day');
    expect(metin).toMatch(/^\*.+ · End-of-day cash report KR-\d{8}/);
    expect(metin).not.toMatch(/Diğer|Açılış|Sayılan|Gün içinde|gün sonu/);
    // Kasa raporu metninde ayrı blok: belge sayısı ve toplam, yol başına (M-Pesa ve kart dahil), KDV dökümü, net ciro
    const { money } = await import('@shared/kasa-raporu-metni');
    const blokMetni = metin.split('\n\n').find((b) => b.startsWith('*Returns of earlier days’ sales*'))!;
    expect(blokMetni).toBeDefined();
    expect(blokMetni).toContain(`Return slips: 5 · ${money(toplam / 100)} (not in sales)`);
    for (const p of blok.payments) expect(blokMetni).toContain(`• ${p.name}: ${money(p.amount / 100)}`);
    expect(blokMetni).toContain('• VAT C 0%: net');
    expect(blokMetni).toContain('• VAT B 16%: net');
    const zToplam = (buildDayPayload(ids.gun2) as { z: { zTotal: number } }).z.zTotal;
    expect(blokMetni).toContain(`Net sales (sales − returns): ${money(Math.round((zToplam - toplam / 100) * 100) / 100)}`);
    // Blok Z'den sonra, Kasa'dan önce
    expect(metin.indexOf('*Returns of earlier')).toBeGreaterThan(metin.indexOf('*End of day (Z)*'));
    expect(metin.indexOf('*Returns of earlier')).toBeLessThan(metin.indexOf('*Cash drawer*'));
    // İadesiz paket (Türkiye): blok yok
    const { kasaRaporuGirdisi, kasaRaporuMetni } = await import('@shared/kasa-raporu-metni');
    const paket = buildDayPayload(ids.gun2) as Parameters<typeof kasaRaporuGirdisi>[0];
    const iadesiz = kasaRaporuGirdisi({ ...paket, iadeler: undefined }, { isletme: 'X', by: 'Y' });
    expect(iadesiz.meta).not.toHaveProperty('iadeler');
    expect(kasaRaporuMetni(iadesiz.rapor, iadesiz.meta)).not.toContain('Önceki gün iadeleri');

    // Kenya mağazasının iade fişi ve Z'nin iade bloğu şubenin dilinde (İngilizce), cihazın dili ne olursa olsun (KP-19);
    // dili Türkçe olan şubede Türkçe
    const { DILLER, etkinDiliKur } = await import('@shared/dil');
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const PRINT = '../src/lib/print';
    const { IadeFisi, ZReceipt } = (await import(/* @vite-ignore */ PRINT)) as { IadeFisi: import('react').FC<Record<string, unknown>>; ZReceipt: import('react').FC<Record<string, unknown>> };
    const sade = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(sade.profil?.dil).toBe('en');
    // Dili Türkçe olmayan mağazanın hazır fişinde KDV dökümü kapalı (0.87.0): iade fişinde yok, Z'de var. Dökümün dili
    // ayar açıkken denenir
    expect(sade.settings.receiptVat).toBe(false);
    expect(renderToStaticMarkup(createElement(IadeFisi, { boot: sade, belge }))).not.toMatch(/VAT|KDV/);
    expect(renderToStaticMarkup(createElement(ZReceipt, { boot: sade, date: '2026-12-12', zNo: 2, s: z2.summary, closedAt: Date.now() }))).toContain('VAT rate / net');
    const boot: BootstrapDTO = { ...sade, settings: { ...sade.settings, receiptVat: true } };
    try {
      for (const cihaz of DILLER) {
        etkinDiliKur(cihaz);
        const fisEn = renderToStaticMarkup(createElement(IadeFisi, { boot, belge }));
        expect(fisEn).toContain('VAT rate / net');
        expect(fisEn).not.toMatch(/KDV oranı|matrah/);
        const zEn = renderToStaticMarkup(createElement(ZReceipt, { boot, date: '2026-12-12', zNo: 2, s: z2.summary, closedAt: Date.now() }));
        expect(zEn).toContain('VAT rate / net');
        expect(zEn).toContain('Returns from earlier days');
        expect(renderToStaticMarkup(createElement(IadeFisi, { boot: { ...boot, profil: { ...boot.profil!, dil: 'tr' } }, belge }))).toContain('KDV oranı / matrah');
      }
    } finally {
      etkinDiliKur('tr');
    }
    const zView = src('src/pages/cash/ZView.tsx');
    expect(zView).toContain("{r.kdv.length > 0 && <Group>{t('iade.z.kdv')}</Group>}");
    expect(zView).toContain("t('iade.z.matrah', { tutar: tlKesin(k.base) })");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('gün silme: fişinden başka günde iade yazılmış gün silinmez, "Geçişi tamamla" onu önermez; hiçbir şey silinmez', async () => {
    const { db, schema } = client;
    const { getSettings } = await import('../server/lib/settings');
    const iadeSayisi = say(schema.returns);
    // 1. günün online siparişi (öteki engel) bu deneme için kasada satılmış sayılır
    const O = schema.orders;
    db.update(O).set({ source: 'pos', extPaid: false }).where(eq(O.id, fis.f.id)).run();
    const gunSil = (id: string) => h.ok<{ block: string | null; date: string }>('patron', 'GET', `/cash/days/${id}/delete`);
    // 1. gün: fişlerinden 2. günde iade yazıldı
    const c1 = await gunSil(ids.gun1);
    expect(c1.block).toMatch(/başka bir günde iade yapılmış/);
    const r = await h.call<{ code: string }>('patron', 'POST', `/cash/days/${ids.gun1}/delete`, { confirmDate: c1.date });
    expect([r.status, r.json.code]).toEqual([409, 'day_not_deletable']);
    expect(say(schema.returns)).toBe(iadeSayisi);
    // 2. gün: iadeleri kendi gününde yazılmış; silinirse iadeler günle gider (engel yok)
    expect((await gunSil(ids.gun2)).block).toBeNull();

    // "Geçişi tamamla" (gerçek görünen günler): 2. gün kanıtlı (panele gitmiş), 1. gün öncesi ama fişinden 2. günde iade var
    expect(getSettings().liveSince).toBeNull();
    const gunler = db.select().from(schema.businessDays).all();
    const D = schema.businessDays;
    try {
      db.update(D).set({ trainingDay: false }).run();
      db.update(D).set({ date: addDays(bugun, -1), exportedAt: Date.now() }).where(eq(D.id, ids.gun2)).run();
      const durum = () => h.ok<{ earlyRealDays: { days: number } | null }>('patron', 'GET', '/admin/deneme');
      expect((await durum()).earlyRealDays).toBeNull();
      // İade belgesi silinecek günlerin içinde kalıyorsa (2. gün de kanıtsız) ikisi birlikte önerilir
      db.update(D).set({ exportedAt: null }).where(eq(D.id, ids.gun2)).run();
      expect((await durum()).earlyRealDays).toMatchObject({ days: 2 });
    } finally {
      for (const g of gunler) db.update(D).set({ trainingDay: g.trainingDay, date: g.date, exportedAt: g.exportedAt }).where(eq(D.id, g.id)).run();
      db.update(O).set({ source: 'laffogato', extPaid: true }).where(eq(O.id, fis.f.id)).run();
    }
    expect(say(schema.returns)).toBe(iadeSayisi);
  });

  it('"Denemeyi bitir" iade belgelerini ve sayacı siler; hijyen işareti ve iade süresi kurulumdur, kalır', async () => {
    expect(say(client.schema.returns)).toBeGreaterThan(0);
    // Stoğu açık mağazada bitirme reddedilir, iadeler durur (tests/deneme-stok-bekcisi.test.ts); stoksuz mağaza bitirir
    const iadeSayisi = say(client.schema.returns);
    const ret = await h.call<{ code: string }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect([ret.status, ret.json.code, say(client.schema.returns)]).toEqual([409, 'stok_korunuyor', iadeSayisi]);
    await profiliKur({ ...MAGAZA, ozellikler: ['barkod', 'mobilpara', 'iade'] });
    const r = await h.call<{ already: boolean }>('patron', 'POST', '/admin/deneme/bitir', { pin: PINS.patron, newPin: '482915' });
    expect(r.status).toBe(200);
    expect(r.json.already).toBe(false);
    expect([say(client.schema.returns), say(client.schema.returnItems), say(client.schema.returnPayments)]).toEqual([0, 0, 0]);
    expect(client.db.select().from(client.schema.syncState).all().find((s) => s.key === 'iade.no')).toBeUndefined();
    expect(say(client.schema.productNoReturn)).toBe(1);
  });
});
