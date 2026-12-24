import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { imzaMetni, komutDogrula, type KomutKaydi, type KomutSonucu, type KomutTuru } from '@shared/kontrol';
import { ALL_PERMISSIONS, ROLE_DEFAULTS, ROLES } from '@shared/permissions';
import { type SubeProfili, VARSAYILAN_PROFIL } from '@shared/profil';
import {
  ekranAcik,
  ekranSinifi,
  kapiAcik,
  kapiBoyutu,
  PROFIL_AYARLARI,
  PROFIL_EKRANLARI,
  PROFIL_KAPI_ANAHTARLARI,
  PROFIL_KAPILARI,
  PROFIL_KOMUTLARI,
  PROFIL_UCLARI,
  profilAyarlari,
  profilKapaliMetni,
  ucKapisi,
} from '@shared/profil-ekranlari';
import { SERVICE_MODES } from '@shared/service-mode';
import type { BootstrapDTO } from '@shared/types';
import { type Harness, startApp } from './harness';

/**
 * Mağaza ve yurt dışı ön ayarı (KP-12; shared/profil-ekranlari.ts, server/lib/profil-kapisi.ts): iki boyut (iş türü,
 * ülke), üç birleşim (mağaza ve Türkiye, kafe ve Kenya, mağaza ve Kenya) için kapalı uçlar, açılış verisi, ayarlar, menü,
 * yetkiler ve AsilPOS Uzaktan komutunun kasadaki reddi. Varsayılan profilde hiçbir kapı çalışmaz (kilit:
 * tests/profil-kapilari-sabit.test.ts). Kurulum temizliği: tests/perakende-kurulum.test.ts
 */

const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const PERAKENDE_TR = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] } as const;
const KAFE_KE = { v: 1, ulke: 'KE', isTuru: 'kafe', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: [] } as const;
const PERAKENDE_KE = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: KE_VERGI, ozellikler: ['barkod', 'mobilpara'] } as const;
const BIRLESIMLER = { perakendeTR: PERAKENDE_TR, kafeKE: KAFE_KE, perakendeKE: PERAKENDE_KE } as const;
type Birlesim = keyof typeof BIRLESIMLER;
const profil = (b: Birlesim) => BIRLESIMLER[b] as unknown as SubeProfili;

/** Hangi birleşimde hangi kapı kapalı: iş türü kapıları mağazada, ülke kapıları Kenya'da, ikisi birden her iki durumda */
const KAPALI: Record<Birlesim, string[]> = {
  perakendeTR: ['masa', 'mutfak', 'bahsis', 'rezervasyon', 'cagri', 'karaoke', 'secenek', 'malGirisi', 'porsiyon', 'servisUcreti', 'yemekKarti', 'paketPlatform', 'site'],
  kafeKE: ['servisUcreti', 'yemekKarti', 'paketPlatform', 'site', 'yazarkasa', 'oncekiDonem'],
  perakendeKE: [...PROFIL_KAPI_ANAHTARLARI],
};

const src = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('tablo (saf)', () => {
  it('her kapının boyutu: kafeye özel, Türkiye’ye özel ya da ikisi', () => {
    const boyut = Object.fromEntries(PROFIL_KAPI_ANAHTARLARI.map((k) => [k, kapiBoyutu(k)]));
    expect(boyut).toEqual({
      masa: 'isTuru',
      mutfak: 'isTuru',
      bahsis: 'isTuru',
      rezervasyon: 'isTuru',
      cagri: 'isTuru',
      karaoke: 'isTuru',
      secenek: 'isTuru',
      malGirisi: 'isTuru',
      porsiyon: 'isTuru',
      servisUcreti: 'ikisi',
      yemekKarti: 'ikisi',
      paketPlatform: 'ikisi',
      site: 'ikisi',
      yazarkasa: 'ulke',
      oncekiDonem: 'ulke',
    });
  });

  it('birleşimlerde kapalı kapılar; varsayılan profilde (ya da profil yokken) hepsi açık', () => {
    for (const [b, kapali] of Object.entries(KAPALI) as [Birlesim, string[]][]) {
      expect([b, PROFIL_KAPI_ANAHTARLARI.filter((k) => !kapiAcik(k, profil(b)))]).toEqual([b, kapali]);
    }
    for (const p of [null, undefined, VARSAYILAN_PROFIL, { ...VARSAYILAN_PROFIL, ozellikler: ['masa', 'mutfak'] }]) {
      expect(PROFIL_KAPI_ANAHTARLARI.every((k) => kapiAcik(k, p))).toBe(true);
    }
  });

  it('kapalı kapının metni nedenini söyler (önce iş türü)', () => {
    expect(profilKapaliMetni('masa', profil('perakendeKE'))).toBe('Masalar mağaza şubesinde kullanılmıyor');
    expect(profilKapaliMetni('yazarkasa', profil('kafeKE'))).toBe('Yazarkasa POS Türkiye dışındaki şubede kullanılmıyor');
    expect(profilKapaliMetni('yemekKarti', profil('kafeKE'))).toBe('Yemek kartı Türkiye dışındaki şubede kullanılmıyor');
    expect(profilKapaliMetni('yemekKarti', profil('perakendeTR'))).toBe('Yemek kartı mağaza şubesinde kullanılmıyor');
  });

  it('varsayılan profilde ayarlar aynı nesne; mağazada self servis, bar, bahşiş ve servis ücreti kapalı; Kenya’da yazarkasa kapalı', () => {
    const s = { serviceMode: 'masa', barEnabled: true, tipsEnabled: true, serviceRate: 10, okcProvider: 'simulator', okcTokenKabloOto: true, menuAutoSync: true, onlineOrdersSync: true, kitchenWarnMinutes: 7 };
    expect(profilAyarlari(s, null)).toBe(s);
    expect(profilAyarlari(s, VARSAYILAN_PROFIL)).toBe(s);
    expect(profilAyarlari(s, profil('perakendeTR'))).toEqual({ ...s, serviceMode: 'self', barEnabled: false, tipsEnabled: false, serviceRate: 0, menuAutoSync: false, onlineOrdersSync: false });
    expect(profilAyarlari(s, profil('kafeKE'))).toEqual({ ...s, serviceRate: 0, okcProvider: 'kapali', okcTokenKabloOto: false, menuAutoSync: false, onlineOrdersSync: false });
    // Girdi değişmez (kayıtlı değer korunur)
    expect(s.serviceMode).toBe('masa');
    for (const k of Object.values(PROFIL_AYARLARI)) expect(PROFIL_KAPI_ANAHTARLARI).toContain(k.kapi);
  });

  it('uç desenleri: alt yollar, istisna, en özel kayıt', () => {
    expect(ucKapisi('GET', '/floor')).toBe('masa');
    expect(ucKapisi('GET', '/floors')).toBeNull();
    expect(ucKapisi('POST', '/admin/tables/qr/sync')).toBe('masa');
    expect(ucKapisi('POST', '/orders/abc/move')).toBe('masa');
    expect(ucKapisi('POST', '/orders/abc/payments')).toBeNull();
    expect(ucKapisi('POST', '/orders/abc/room/start')).toBe('karaoke');
    expect(ucKapisi('GET', '/admin/floor/site-karaoke-price')).toBe('karaoke');
    expect(ucKapisi('GET', '/okc/status')).toBe('yazarkasa');
    expect(ucKapisi('GET', '/okc/store-copies')).toBeNull();
    expect(ucKapisi('POST', '/okc/store-copies/x/claim')).toBeNull();
    expect(ucKapisi('POST', '/public/okc/tokenx/webhook')).toBe('yazarkasa');
    expect(ucKapisi('GET', '/sync/lafmaliyet/stok/malzemeler')).toBe('malGirisi');
    expect(ucKapisi('GET', '/sync/lafmaliyet/gun/x')).toBeNull();
    expect(ucKapisi('GET', '/bootstrap')).toBeNull();
    for (const u of PROFIL_UCLARI) if (u.kapi) expect(PROFIL_KAPI_ANAHTARLARI).toContain(u.kapi);
    for (const k of Object.values(PROFIL_KOMUTLARI)) expect(PROFIL_KAPI_ANAHTARLARI).toContain(k);
  });
});

describe('her ekranın tabloda sınıfı var (yeni kafe ekranı tabloya girmeden eklenemez)', () => {
  it('App.tsx rotaları, yönetim bölümleri ve e2e/run.mjs ROUTES’taki her ekran adresi', async () => {
    const app = [...src('src/App.tsx').matchAll(/<Route path="(\/[a-z-:/]*?)(?:\/\*|\/:[a-z]+)?"/g)].map((m) => m[1]!);
    const { ADMIN_SECTIONS } = await import('../src/components/admin/sections');
    const { DOWNLOAD_PATH, KONTROL_PATH, MERKEZ_PATH } = await import('../src/lib/download');
    const run = src('e2e/run.mjs');
    const i = run.indexOf('const ROUTES = {');
    const blok = run.slice(i, run.indexOf('\n};', i));
    const e2e = [...blok.matchAll(/'(\/[a-z][^'\s]*)'/g)].map((m) => m[1]!.split('?')[0]!).filter((p) => !/^\/(api|reports|orders|bootstrap|platforms)(\/|$)/.test(p));
    const adresler = [...new Set([...app, ...ADMIN_SECTIONS.map((s) => s.to), ...e2e, DOWNLOAD_PATH, KONTROL_PATH, MERKEZ_PATH, '/cagri', '/musteri-ekrani', '/giris'])];
    expect(adresler.length).toBeGreaterThan(30);
    for (const a of adresler) expect([a, ekranSinifi(a) !== null]).toEqual([a, true]);
    // Tablonun her kaydı gerçek bir ekran (eski kayıt kalmasın)
    for (const k of Object.keys(PROFIL_EKRANLARI)) expect([k, adresler.includes(k)]).toEqual([k, true]);
  });

  it('kapalı ekranlar: mağazada masa, bar, rezervasyon, çağrı; yurt dışında yazarkasa ve eğitim cihazı; ikisinde paket platformları; stok yalnız stoklu mağazada', () => {
    const kapali = (b: Birlesim) => Object.keys(PROFIL_EKRANLARI).filter((k) => !ekranAcik(k, profil(b)));
    // Stok (KP-16a) ve İade (KP-17a) ters kapı: yalnız mağazada ve `stok` ya da `iade` özelliğiyle açık; buradaki birleşimlerde özellik yok
    expect(kapali('perakendeTR')).toEqual(['/masalar', '/mutfak', '/rezervasyon', '/cagri', '/yonetim/secenekler', '/yonetim/mal-girisi', '/yonetim/stok', '/iade', '/etiket', '/yonetim/masa-plani', '/yonetim/platformlar']);
    expect(kapali('kafeKE')).toEqual(['/cihaz', '/yonetim/stok', '/iade', '/etiket', '/yonetim/yazarkasa', '/yonetim/platformlar']);
    expect(kapali('perakendeKE')).toEqual(['/masalar', '/mutfak', '/cihaz', '/rezervasyon', '/cagri', '/yonetim/secenekler', '/yonetim/mal-girisi', '/yonetim/stok', '/iade', '/etiket', '/yonetim/masa-plani', '/yonetim/yazarkasa', '/yonetim/platformlar']);
    expect(ekranAcik('/yonetim/stok', { ...profil('perakendeKE'), ozellikler: ['barkod', 'stok'] })).toBe(true);
    expect(ekranAcik('/yonetim/stok', { ...profil('kafeKE'), ozellikler: ['stok'] })).toBe(false);
    expect(ekranAcik('/yonetim/stok', null)).toBe(false);
    // Etiket basımı aynı kural: yalnız mağazada ve `etiket` özelliğiyle
    expect(ekranAcik('/etiket', { ...profil('perakendeKE'), ozellikler: ['barkod', 'etiket'] })).toBe(true);
    expect(ekranAcik('/etiket', { ...profil('kafeKE'), ozellikler: ['etiket'] })).toBe(false);
    expect(ekranAcik('/etiket', null)).toBe(false);
    expect(ekranAcik('/yonetim/masa-plani/x', profil('perakendeTR'))).toBe(false);
    expect(ekranAcik('/adisyon/01ABC', profil('perakendeKE'))).toBe(true);
  });
});

describe('menü ve yönetim bölümleri (profil verilince)', () => {
  it('varsayılan profil menüyü değiştirmez; mağazada Masalar, Bar ve Rezervasyon yok, ana ekran tezgâh satışı', async () => {
    const { visibleNav, homePath } = await import('../src/lib/nav');
    const { visibleSections } = await import('../src/components/admin/sections');
    for (const rol of ROLES) {
      const izin = new Set(ROLE_DEFAULTS[rol]);
      const can = (p: string) => izin.has(p as never);
      for (const mod of SERVICE_MODES) {
        const opts = { bar: true, tablesInUse: true };
        expect(visibleNav(can, mod, { ...opts, profil: VARSAYILAN_PROFIL })).toEqual(visibleNav(can, mod, opts));
        expect(homePath(can, mod, VARSAYILAN_PROFIL)).toBe(homePath(can, mod));
      }
      expect(visibleSections(can, true, true, VARSAYILAN_PROFIL)).toEqual(visibleSections(can, true, true));
    }
    const patron = (p: string) => ALL_PERMISSIONS.includes(p as never);
    // Mağazada sunucu servis modunu self verir (ayarların kapısı) ve barı kapatır
    expect(visibleNav(patron, 'self', { bar: false, tablesInUse: false, profil: profil('perakendeKE') }).map((n) => n.to)).toEqual(['/satis', '/siparisler', '/kasa', '/musteriler', '/raporlar', '/patron', '/yonetim']);
    expect(visibleNav(patron, 'masa', { bar: true, tablesInUse: true, profil: profil('perakendeTR') }).map((n) => n.to)).not.toContain('/rezervasyon');
    expect(visibleSections(patron, false, true, profil('perakendeKE')).map((s) => s.key)).toEqual(['genel', 'raporlar', 'menu', 'musteri-ekrani', 'odeme', 'personel', 'roller', 'entegrasyon', 'baglanti-bilgileri', 'ag', 'ayarlar', 'denetim', 'hata-kaydi']);
    expect(visibleSections(patron, false, true, profil('kafeKE')).map((s) => s.key)).not.toContain('yazarkasa');
    // Bar ekranı rolü mağazada bar ekranını açamaz, kasası da yoksa yardıma
    const mutfak = (p: string) => ROLE_DEFAULTS.mutfak.includes(p as never);
    expect(homePath(mutfak, 'self', profil('perakendeTR'))).toBe('/yardim');
    expect(homePath(mutfak, 'self')).toBe('/mutfak');
    const kasiyer = (p: string) => ROLE_DEFAULTS.kasiyer.includes(p as never);
    expect(homePath(kasiyer, 'self', profil('perakendeKE'))).toBe('/satis');
  });
});

// ─── Sunucu ─────────────────────────────────────────────────────────────────

const SECRET = 'p'.repeat(40);
let h: Harness;
let KURULUM = '';

beforeAll(async () => {
  h = await startApp();
  const { env } = await import('../server/env');
  Object.assign(env, { merkezUrl: 'https://merkez-perakende.test', cloudSecret: SECRET });
  KURULUM = (await import('../server/sync/merkez')).identity().id;
}, 60_000);
afterAll(() => {
  vi.restoreAllMocks();
  h?.cleanup();
});

/** Profili uygular (kasa deneme modunda, gerçek kullanım yok: kilitli alanlar da değişir) */
async function profiliKur(p: unknown) {
  const { profilHaber } = await import('../server/sync/panel-profil');
  expect(['uygulandi', 'ayni']).toContain(profilHaber(p));
}

/** Kapanan uçlar: perakendede masa ve bar, yurt dışında yazarkasa; her biri hangi kapıya bağlı */
const KAPANAN_UCLAR: [string, string, string, unknown?][] = [
  ['masa', 'GET', '/floor'],
  ['masa', 'GET', '/admin/floor'],
  ['masa', 'POST', '/admin/sections', { name: 'Bahçe' }],
  ['masa', 'POST', '/orders', { type: 'masa', tableId: 'x' }],
  ['mutfak', 'GET', '/kitchen'],
  ['mutfak', 'GET', '/admin/stations'],
  ['mutfak', 'GET', '/reports/prep'],
  ['rezervasyon', 'GET', '/reservations?date=2026-12-09'],
  ['cagri', 'GET', '/public/board'],
  ['karaoke', 'GET', '/sync/karaoke'],
  ['secenek', 'GET', '/admin/happy-hours'],
  ['secenek', 'POST', '/admin/option-groups', { name: 'Süt', kind: 'single', items: [] }],
  ['malGirisi', 'GET', '/sync/lafmaliyet/stok/girisler'],
  ['paketPlatform', 'GET', '/platforms'],
  ['paketPlatform', 'GET', '/reports/platforms'],
  ['yazarkasa', 'GET', '/okc/status'],
  ['yazarkasa', 'GET', '/okc/simulator/baskets'],
  ['oncekiDonem', 'POST', '/sync/lafmaliyet/modpos/pull'],
  ['site', 'POST', '/sync/menu/preview'],
];

describe.each(Object.keys(BIRLESIMLER) as Birlesim[])('sunucu: %s', (b) => {
  beforeAll(async () => {
    await profiliKur(BIRLESIMLER[b]);
  });

  it('kapalı kapının ucu 403 profil_kapali, nedeniyle; açık kapınınki eskisi gibi', async () => {
    for (const [kapi, m, yol, govde] of KAPANAN_UCLAR) {
      const r = await h.call<{ code: string; error: string; kapi?: string }>('patron', m, yol, govde);
      if (KAPALI[b].includes(kapi)) {
        expect([yol, r.status, r.json.code, r.json.kapi]).toEqual([yol, 403, 'profil_kapali', kapi]);
        expect(r.json.error).toBe(profilKapaliMetni(kapi as never, profil(b)));
      } else {
        expect([yol, r.json?.code]).not.toEqual([yol, 'profil_kapali']);
      }
    }
    // Nüsha kuyruğu her profilde (ödeme sonrası her ekran sorar)
    expect((await h.call('kasa', 'GET', '/okc/store-copies')).status).toBe(200);
  });

  it('açılış verisi: mağazada masa ve bölüm yok; yemek kartı listede yok; ayarların etkin değeri', async () => {
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    const magaza = b !== 'kafeKE';
    expect(boot.tables.length > 0).toBe(!magaza);
    expect(boot.sections.length > 0).toBe(!magaza);
    expect(boot.paymentMethods.some((m) => m.kind === 'yemek')).toBe(false);
    expect(boot.settings).toMatchObject(magaza ? { serviceMode: 'self', barEnabled: false, tipsEnabled: false, serviceRate: 0 } : { serviceRate: 0 });
    expect(boot.integrations.okc.provider).toBe(b === 'perakendeTR' ? 'simulator' : 'kapali');
    expect(boot.integrations.laffogatoUrl).toBe('');
    expect(boot.profil?.isTuru).toBe(BIRLESIMLER[b].isTuru);
  });

  it('gövdeye bağlı kapılar: yemek kartıyla ödeme, kişi sayısı, kapalı ayar, porsiyon, seçenek grubu', async () => {
    const { db, schema } = await import('../server/db/client');
    const yemek = db.select().from(schema.paymentMethods).all().find((m) => m.kind === 'yemek')!;
    const r = await h.call<{ code: string }>('kasa', 'POST', '/orders/yok/payments', { methodId: yemek.id, amount: 100 });
    expect([r.status, r.json.code]).toEqual([403, 'profil_kapali']);
    const yeni = await h.call<{ code: string }>('patron', 'POST', '/admin/payment-methods', { name: 'Sodexo', kind: 'yemek', zField: 'meal_card', color: '#123456', sort: 9 });
    expect([yeni.status, yeni.json.code]).toEqual([403, 'profil_kapali']);
    // Kapalı ayarın farklı değeri reddedilir; etkin değerin aynısı (bütün formu gönderen kayıt) yazılmaz, kayıtlı değer kalır
    const once = (await import('../server/lib/settings')).getLocalSettings();
    expect((await h.call<{ code: string }>('patron', 'PUT', '/admin/settings', { serviceRate: 12 })).json.code).toBe('profil_kapali');
    await h.ok('patron', 'PUT', '/admin/settings', { serviceRate: 0 });
    expect((await import('../server/lib/settings')).getLocalSettings().serviceRate).toBe(once.serviceRate);
    const urun = h.boot.products.find((p) => !p.extSource)!;
    // Kayıtlı değerden farklı porsiyon (aynısı yazılmadan geçer: tests/perakende-kafe-kalanlari.test.ts)
    const kayitli = db.select().from(schema.products).all().find((p) => p.id === urun.id)!.portionsLeft;
    const porsiyon = await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${urun.id}`, { portionsLeft: (kayitli ?? 0) + 5 });
    expect(porsiyon.json.code === 'profil_kapali').toBe(b !== 'kafeKE');
    if (b !== 'kafeKE') {
      const kisi = await h.call<{ code: string }>('kasa', 'PATCH', '/orders/yok', { guests: 3 });
      expect([kisi.status, kisi.json.code]).toEqual([403, 'profil_kapali']);
      expect((await h.call<{ code: string }>('patron', 'PUT', '/admin/settings', { serviceMode: 'masa' })).json.code).toBe('profil_kapali');
      const grup = h.boot.optionGroups[0]!;
      expect((await h.call<{ code: string }>('patron', 'PATCH', `/admin/products/${urun.id}`, { groupIds: [grup.id] })).json.code).toBe('profil_kapali');
    }
  });

  it('roller: kapalı ekranın yetkisi rol ekranında yok, kayıtlı set korunur; garson ve bar ekranı rolü yeni personele verilmez', async () => {
    const magaza = b !== 'kafeKE';
    const roles = await h.ok<{ groups: { permissions: string[] }[]; roles: { role: string; permissions: string[] }[] }>('patron', 'GET', '/admin/roles');
    const gorunen = roles.groups.flatMap((g) => g.permissions);
    expect(gorunen.includes('masa.islem')).toBe(!magaza);
    expect(gorunen.includes('mutfak.ekran')).toBe(!magaza);
    // Garson rolü hesabı olduğu için listede kalır (örnek hesap)
    expect(roles.roles.map((r) => r.role)).toContain('garson');
    // Kasiyer rolünün setinden görünen bir yetki çıkarılır: gizli yetkiler (masa, bar, rezervasyon) kayıtta kalır
    const kasiyer = roles.roles.find((r) => r.role === 'kasiyer')!;
    const gonder = kasiyer.permissions.filter((p) => gorunen.includes(p) && p !== 'cari.yonet');
    const sonuc = await h.ok<{ permissions: string[] }>('patron', 'PUT', '/admin/roles/kasiyer', { permissions: gonder });
    expect(sonuc.permissions).not.toContain('cari.yonet');
    for (const p of ['masa.islem', 'mutfak.ekran', 'rezervasyon.yonet']) expect([p, sonuc.permissions.includes(p)]).toEqual([p, true]);
    await h.ok('patron', 'PUT', '/admin/roles/kasiyer', { permissions: kasiyer.permissions });
    const garson = await h.call<{ code: string }>('patron', 'POST', '/admin/users', { name: 'Yeni', role: 'garson', color: '#123456', maxDiscountPct: 0, permGrant: [], permRevoke: [], pin: '481593' });
    expect(garson.json.code === 'profil_kapali').toBe(magaza);
  });
});

describe('AsilPOS Uzaktan komutu kasada aynı kapıdan geçer', () => {
  let seq = 0;
  function komut(tur: KomutTuru, veri: unknown): KomutKaydi {
    const d = komutDogrula(tur, veri);
    if (!d.ok) throw new Error(d.hata);
    const base = { id: `k_perakende${String(++seq).padStart(4, '0')}abcdefgh`, tur: d.tur, veri: d.veri, at: Date.now(), kim: 'sahip@laffogato.test', kurulum: KURULUM, rol: 'sahip' as const };
    return { ...base, ozet: 'Bulutun özeti', imza: createHmac('sha256', SECRET).update(imzaMetni(base)).digest('base64url') };
  }
  async function uygula(...komutlar: KomutKaydi[]): Promise<KomutSonucu[]> {
    const { kontrolYaniti } = await import('../server/sync/kontrol');
    await kontrolYaniti({ durumIste: false, komutlar });
    const { getSyncState } = await import('../server/lib/settings');
    const list = getSyncState<KomutSonucu[]>('kontrol.sonuclar') ?? [];
    return komutlar.map((c) => list.find((s) => s.id === c.id)!);
  }

  it('mağaza kasası servis modu ve seçenek komutunu reddeder, ret denetim kaydında; kafe ve Kenya kasası uygular', async () => {
    await profiliKur(PERAKENDE_KE);
    const secenek = h.boot.optionGroups[0]!.items[0]!;
    const [servis, sec] = await uygula(komut('ayar.servis', { mod: 'masa' }), komut('secenek.satis', { id: secenek.id, satista: false }));
    expect(servis).toMatchObject({ durum: 'reddedildi', mesaj: 'Masalar mağaza şubesinde kullanılmıyor' });
    expect(sec).toMatchObject({ durum: 'reddedildi', mesaj: 'Seçenek grupları ve happy hour mağaza şubesinde kullanılmıyor' });
    const { db, schema } = await import('../server/db/client');
    const red = db.select().from(schema.auditLog).all().filter((a) => a.action === 'uzaktan.red');
    expect(red.some((a) => a.message.includes('Masalar mağaza şubesinde kullanılmıyor'))).toBe(true);
    // Hiçbir şey yazılmadı
    expect((await import('../server/lib/settings')).getLocalSettings().serviceMode).toBe('self');
    await profiliKur(KAFE_KE);
    const [kafe] = await uygula(komut('ayar.servis', { mod: 'masa' }));
    expect(kafe).toMatchObject({ durum: 'uygulandi' });
  });

  it('uç kapısı ayrıca: komutun çağırdığı uç da kapalıysa reddeder (tablo dışı komut yine korunur)', () => {
    // Uzaktan komutlarının uçları PROFIL_UCLARI'ndan geçer: kontrol.ts uygulamayı kasanın kendi uçlarıyla yapar
    expect(src('server/sync/kontrol.ts')).toMatch(/const kapi = komutKapisi\(d\.tur\);\n\s+if \(kapi && !kasadaAcik\(kapi\)\) return red\(profilKapaliMetni\(kapi, kasaProfili\(\)\)\);/);
    expect(src('server/app.ts')).toContain("app.use('/api/*', profilKapisiMiddleware);");
  });
});

describe('varsayılan profil: hiçbir kapı çalışmaz', () => {
  it('profil varsayılana dönünce kapanan her uç eski yanıtına döner', async () => {
    await profiliKur({ ...VARSAYILAN_PROFIL });
    for (const [, m, yol, govde] of KAPANAN_UCLAR) {
      const r = await h.call<{ code?: string }>('patron', m, yol, govde);
      expect([yol, r.json?.code]).not.toEqual([yol, 'profil_kapali']);
    }
    const boot = await h.ok<BootstrapDTO>('kasa', 'GET', '/bootstrap');
    expect(boot.profil).toBeUndefined();
    expect(boot.tables.length).toBeGreaterThan(0);
    expect(boot.paymentMethods.some((m) => m.kind === 'yemek')).toBe(true);
  });
});
