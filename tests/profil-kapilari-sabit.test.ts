import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startApp } from './harness';

/**
 * Türkiye kilidi, kapılar (KP-12; docs/09-KENYA-PERAKENDE.md §3.3 kural 1): şube profiline bağlanan ekran ve uç kapıları
 * profili varsayılan (Türkiye kafesi) kasada hiçbir şeyi değiştirmez. Beklenen dosya
 * (tests/fixtures/profil-varsayilan.golden.json) kapılardan ÖNCEKİ kodla üretildi; yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/profil-kapilari-sabit.test.ts
 *
 * Sabitlenenler: rol başına kasa menüsü (her servis modu, bar açık ve kapalı), telefonun alt sekmeleri, açılış ekranı,
 * yönetim bölümleri (site ve panel bağlı ya da değil); açılış verisinin kapılara değen alanları (ayarlar, yazarkasa,
 * ödeme türleri, alan listesi); kurulumun ve sitesiz kurulum temizliğinin bıraktığı bölümler, masalar, ödeme türleri,
 * kategoriler ve yerel ürünler; perakende ve yurt dışı kasada kapanacak uçların bugünkü yanıtı (durum ve kod)
 */

const DOSYA = new URL('./fixtures/profil-varsayilan.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

let h: Harness;
beforeAll(async () => {
  h = await startApp();
});
afterAll(() => h.cleanup());

async function menuAgaci() {
  const { visibleNav, phoneTabs, homePath } = await import('../src/lib/nav');
  const { visibleSections } = await import('../src/components/admin/sections');
  const { ROLES, ROLE_DEFAULTS } = await import('@shared/permissions');
  const { SERVICE_MODES } = await import('@shared/service-mode');
  const out: Record<string, unknown> = {};
  for (const rol of ROLES) {
    const izin = new Set(ROLE_DEFAULTS[rol]);
    const can = (p: string) => izin.has(p as never);
    const modlar: Record<string, unknown> = {};
    for (const mod of SERVICE_MODES) {
      const menu = (bar: boolean, tablesInUse: boolean) => visibleNav(can, mod, { bar, tablesInUse }).map((n) => n.to);
      const tam = visibleNav(can, mod, { bar: true, tablesInUse: false });
      const tabs = phoneTabs(tam);
      modlar[mod] = {
        ana: homePath(can, mod),
        menu: menu(true, false),
        barKapali: menu(false, false),
        masaKullanimda: menu(true, true),
        sekmeler: tabs.tabs.map((n) => n.to),
        daha: tabs.more.map((n) => n.to),
      };
    }
    out[rol] = {
      modlar,
      yonetim: visibleSections(can).map((s) => s.key),
      yonetimSitesiz: visibleSections(can, false).map((s) => `${s.key}:${s.label}`),
      yonetimPanelsiz: visibleSections(can, true, false).map((s) => s.key),
    };
  }
  return out;
}

async function acilisVerisi(kim: string) {
  const b = await h.ok<Record<string, any>>(kim, 'GET', '/bootstrap');
  const s = b.settings;
  return {
    alanlar: Object.keys(b).sort(),
    ayarlar: { serviceMode: s.serviceMode, barEnabled: s.barEnabled, tipsEnabled: s.tipsEnabled, serviceRate: s.serviceRate, askOptions: s.askOptions, demoMode: s.demoMode },
    entegrasyon: Object.keys(b.integrations).sort(),
    okc: { ...b.integrations.okc, mealMethods: b.integrations.okc.mealMethods.map((id: string) => b.paymentMethods.find((m: any) => m.id === id)?.name ?? id) },
    odemeTurleri: b.paymentMethods.map((m: any) => `${m.name}|${m.kind}|${m.zField}|${m.channel ?? ''}|${m.collectVia}`),
    secenekGrubu: b.optionGroups.length,
    istasyon: b.stations.map((x: any) => `${x.name}|${x.kind}`),
    profil: b.profil ?? null,
  };
}

async function kayitlar() {
  const { db, schema } = await import('../server/db/client');
  const bolum = new Map(db.select().from(schema.sections).all().map((s) => [s.id, s.name]));
  const yerel = db
    .select()
    .from(schema.products)
    .all()
    .filter((p) => !p.extSource)
    .map((p) => `${p.name}|${p.kdvRate}|${p.isService ? 'hizmet' : ''}|${p.hidden ? 'gizli' : ''}|${p.active ? 'satista' : 'kapali'}`)
    .sort();
  return {
    bolumler: db.select().from(schema.sections).all().sort((a, b) => a.sort - b.sort).map((s) => s.name),
    masalar: db
      .select()
      .from(schema.tables)
      .all()
      .sort((a, b) => a.sort - b.sort)
      .map((t) => `${bolum.get(t.sectionId)}|${t.name}|${t.kind}|${t.seats}|${t.shape}`),
    odemeTurleri: db
      .select()
      .from(schema.paymentMethods)
      .all()
      .sort((a, b) => a.sort - b.sort)
      .map((m) => `${m.name}|${m.kind}|${m.zField}|${m.channel ?? ''}|${m.active ? 'acik' : 'kapali'}`),
    kategoriler: db.select().from(schema.categories).all().sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'tr')).map((c) => c.name),
    urunSayisi: db.select().from(schema.products).all().length,
    yerelUrunler: yerel,
    kullanicilar: db.select().from(schema.users).all().map((u) => `${u.name}|${u.role}|${u.active ? 'acik' : 'kapali'}`).sort(),
  };
}

/** Perakende ve yurt dışı kasada kapanacak uçların bugünkü yanıtı (patronla; durum ve kod, gövde değil) */
async function uclar() {
  const masa = (await h.ok<{ tables: { id: string }[] }>('patron', 'GET', '/bootstrap')).tables[0]?.id ?? null;
  const istekler: [string, string, unknown?][] = [
    ['GET', '/floor'],
    ['GET', '/kitchen'],
    ['GET', '/reservations?date=2026-12-09'],
    ['GET', '/admin/floor'],
    ['GET', '/admin/happy-hours'],
    ['GET', '/admin/stations'],
    ['GET', '/okc/status'],
    ['GET', '/platforms'],
    ['GET', '/platforms/products'],
    ['GET', '/sync/karaoke'],
    ['GET', '/public/board'],
    ['GET', '/sync/lafmaliyet/stok/malzemeler'],
    ['GET', '/sync/lafmaliyet/stok/girisler'],
    ['GET', '/reports/prep'],
    ['GET', '/okc/simulator/baskets'],
    ['POST', '/orders', { type: 'masa', tableId: masa, guests: 2 }],
  ];
  const out: Record<string, string> = {};
  for (const [m, yol, govde] of istekler) {
    const r = await h.call<{ code?: string | null }>('patron', m, yol, govde);
    out[`${m} ${yol}`] = `${r.status}${r.json && typeof r.json === 'object' && 'code' in r.json ? ` ${r.json.code}` : ''}`;
  }
  return out;
}

describe('profili varsayılan kasada kapılar hiçbir şeyi değiştirmez', () => {
  it('menü, açılış verisi, kurulum kayıtları ve kapanacak uçlar dosyayla aynı', async () => {
    const tohum = await kayitlar();
    const cikti: Record<string, unknown> = {
      menu: await menuAgaci(),
      acilis: { patron: await acilisVerisi('patron'), kasa: await acilisVerisi('kasa'), garson: await acilisVerisi('garson') },
      tohum,
    };
    // Sitesiz kurulum temizliği (DS-2): şubesiz, deneme modundaki yeni kasaya profilsiz kurulum yanıtı `site: false` der
    const { updateSettings } = await import('../server/lib/settings');
    updateSettings({ branchId: null as never });
    const { kurulumuUygula } = await import('../server/sync/kurulum-kodu');
    const sonuc = kurulumuUygula({ sube: { id: 'kadikoy', ad: 'Kadıköy' }, edits: {}, site: false, kip: 'panel' }, Date.now());
    cikti.sitesiz = { ok: sonuc.ok, ...(await kayitlar()) };
    cikti.sitesizAcilis = await acilisVerisi('patron');
    // Uçlar en sonda: masa siparişi denemesi (gün kapalı) temizliği engellemesin
    cikti.uclar = await uclar();
    const metin = `${JSON.stringify(cikti, null, 2)}\n`;
    if (URET || !existsSync(DOSYA)) writeFileSync(DOSYA, metin);
    expect(metin).toBe(readFileSync(DOSYA, 'utf8'));
  });
});
