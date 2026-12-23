import { readFileSync } from 'node:fs';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAGAZA_PROFILI } from '../scripts/olcum/katalog';
import { type Harness, startApp } from './harness';

/**
 * Kendi adı olmayan mağaza L'Affogato adını taşımaz (0.97.0; server/lib/settings.ts `adsizMagazaAyarlari`): ad sırasıyla
 * panelden, kasada yazılandan, şubenin adından gelir; hiçbiri yoksa boştur. Türetilen değer kayda geçmez. Profili
 * varsayılan olan kasada (siteye bağlı kafeler ve franchise) hiçbir değer değişmez.
 */
let h: Harness;
type Ayar = Record<string, unknown> & { businessName: string; receiptHeader: string; receiptFooter: string; customerDisplay: Record<string, unknown>; turetilen?: string[] };
const KAFE_IZI = /affogato|since 1897|eat the cup/i;

const ayarModulu = () => import('../server/lib/settings');
const satirlar = async () => {
  const { db, schema } = await import('../server/db/client');
  return new Map(db.select().from(schema.settings).all().map((r) => [r.key, r.value]));
};
async function profil(p: unknown) {
  const { setSyncState } = await ayarModulu();
  setSyncState('panel.profil', { uygulanan: p, bekleyen: null, at: Date.now() });
  (await import('../server/lib/para')).paraProfiliniKur();
}
const sube = async (id: string, ad: string | null) => (await ayarModulu()).setSyncState('kurulum.sube', { ok: !!ad, sube: ad ? { id, ad } : null, at: Date.now(), hata: null });
async function yaz(patch: Record<string, unknown>, sil: string[] = []) {
  const { db, schema } = await import('../server/db/client');
  const { inArray } = await import('drizzle-orm');
  const s = await ayarModulu();
  if (sil.length) db.delete(schema.settings).where(inArray(schema.settings.key, sil)).run();
  s.updateSettings(patch as never);
}
async function paneldenAd(ad: string | null) {
  const { kimlikHaber } = await import('../server/sync/panel-kimlik');
  kimlikHaber({ ok: true, ...(ad ? { kimlik: { isletme: ad } } : {}) });
}

beforeAll(async () => {
  h = await startApp({}, { branch: 'ornek' });
  const { env } = await import('../server/env');
  Object.assign(env, { lafmaliyetUrl: 'https://panel.ornek.com', lafmaliyetToken: 'l'.repeat(40) });
});
beforeEach(async () => {
  await profil(MAGAZA_PROFILI);
  await paneldenAd(null);
  await sube('ornek', 'Ornek Magaza');
  await yaz({}, ['businessName', 'receiptHeader', 'receiptFooter', 'customerDisplay']);
});
afterAll(() => h.cleanup());

/** İşletmenin adını okuyan uçlar: açılış verisi, oturumsuz giriş ucu, müşteri ekranı */
async function adlar() {
  const boot = await h.ok<{ settings: Ayar }>('kasa', 'GET', '/bootstrap');
  const giris = await h.ok<{ businessName: string }>('', 'GET', '/auth/users');
  const ekran = await h.ok<{ businessName: string }>('', 'GET', '/public/display-config');
  expect([giris.businessName, ekran.businessName]).toEqual([boot.settings.businessName, boot.settings.businessName]);
  return { ad: boot.settings.businessName, fisUstu: boot.settings.receiptHeader, hepsi: JSON.stringify([boot.settings, giris, ekran]) };
}

describe('işletmenin adı: panel, kasada yazılan, şube, hiçbiri', () => {
  it('hiçbir şey yazılmadıysa şubenin adı; fiş üstü de o ad, kafenin adı hiçbir uçta yok', async () => {
    const a = await adlar();
    expect([a.ad, a.fisUstu]).toEqual(['Ornek Magaza', 'Ornek Magaza']);
    expect(a.hepsi).not.toMatch(KAFE_IZI);
  });

  it('şubenin adı değişince izler; kayıt yazılmaz', async () => {
    await adlar();
    await sube('ornek', 'Ornek Magaza Sahil');
    expect((await adlar()).ad).toBe('Ornek Magaza Sahil');
    expect([(await satirlar()).has('businessName'), (await satirlar()).has('receiptHeader')]).toEqual([false, false]);
  });

  it('kasada yazılan ad şubeninkinin, panelin adı ikisinin üstündedir; panel bırakınca yazılan geri gelir', async () => {
    await yaz({ businessName: 'Kasada Yazilan' });
    expect(await adlar()).toMatchObject({ ad: 'Kasada Yazilan', fisUstu: 'Kasada Yazilan' });
    await paneldenAd('Panelin Adi');
    expect(await adlar()).toMatchObject({ ad: 'Panelin Adi', fisUstu: 'Panelin Adi' });
    await paneldenAd(null);
    expect((await adlar()).ad).toBe('Kasada Yazilan');
  });

  it('şubenin adı da bilinmiyorsa (ya da kayıt başka şubeninse) ad boştur, kimlikten ad türetilmez', async () => {
    for (const [id, ad] of [['ornek', null], ['baska', 'Baska Sube']] as const) {
      await sube(id, ad);
      const a = await adlar();
      expect([a.ad, a.fisUstu]).toEqual(['', '']);
      expect(a.hepsi).not.toMatch(KAFE_IZI);
    }
  });

  it('elle boşaltılan ad şubeninkine döner; elle boşaltılan fiş üstü boş kalır', async () => {
    await yaz({ businessName: ' ', receiptHeader: '' });
    expect(await adlar()).toMatchObject({ ad: 'Ornek Magaza', fisUstu: '' });
  });
});

describe('0.84.0 ile kurulmuş mağaza: eski varsayılanlar ayar kaydında', () => {
  it('ad, fiş üstü, fiş altı, slogan ve Türkçe başlıklar güncellenince doğru okunur', async () => {
    const { PUBLIC_DEFAULTS, upgradeStoredSettings, getSettings } = await ayarModulu();
    const d = PUBLIC_DEFAULTS;
    await yaz({ businessName: d.businessName, receiptHeader: d.receiptHeader, receiptFooter: d.receiptFooter, customerDisplay: { ...d.customerDisplay, showClock: false } });
    const oku = () => {
      const s = getSettings();
      return [s.businessName, s.receiptHeader, s.receiptFooter, s.customerDisplay.welcomeTitle, s.customerDisplay.welcomeSubtitle, s.customerDisplay.thanksTitle, s.customerDisplay.showClock];
    };
    const beklenen = ['Ornek Magaza', 'Ornek Magaza', 'Thank you for shopping with us', '', '', '', false];
    expect(oku()).toEqual(beklenen);
    // Açılıştaki tek seferlik düzeltmelerden sonra da (`magaza-slogani` kayıttan sloganı siler)
    upgradeStoredSettings();
    expect(oku()).toEqual(beklenen);
    expect(((await satirlar()).get('customerDisplay') as { welcomeSubtitle: string }).welcomeSubtitle).toBe('');
    expect((await adlar()).hepsi).not.toMatch(/laffogato|eat the cup|hoş geldiniz/i);
  });

  it('Türkçe mağazada kafenin teşekkürü ve karekod yazısı yazılmaz: teşekkür mağazanınki; boş bırakılan da', async () => {
    const { PUBLIC_DEFAULTS, getSettings } = await ayarModulu();
    await profil({ v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: ['barkod'] });
    const ekran = () => getSettings().customerDisplay;
    expect(ekran()).toMatchObject({ welcomeTitle: 'Hoş geldiniz', welcomeSubtitle: '', thanksTitle: 'Bizi tercih ettiğiniz için teşekkürler', qrLabel: '' });
    expect((await adlar()).hepsi).not.toMatch(/afiyet|damga/i);
    await yaz({ customerDisplay: { ...PUBLIC_DEFAULTS.customerDisplay, thanksTitle: ' ' } });
    expect(ekran().thanksTitle).toBe('Bizi tercih ettiğiniz için teşekkürler');
    await yaz({ customerDisplay: { ...PUBLIC_DEFAULTS.customerDisplay, thanksTitle: 'Yine bekleriz', qrLabel: 'Adresimiz' } });
    expect(ekran()).toMatchObject({ thanksTitle: 'Yine bekleriz', qrLabel: 'Adresimiz' });
  });

  it('mağazanın kendi yazdığı metinlere dokunulmaz', async () => {
    const { PUBLIC_DEFAULTS, getSettings } = await ayarModulu();
    const ekran = { ...PUBLIC_DEFAULTS.customerDisplay, welcomeTitle: 'Karibu', welcomeSubtitle: 'Open every day', thanksTitle: 'Asante' };
    await yaz({ businessName: 'Kendi Adi', receiptHeader: 'Bedding and kitchen', receiptFooter: 'See you soon', customerDisplay: ekran });
    expect(getSettings()).toMatchObject({ businessName: 'Kendi Adi', receiptHeader: 'Bedding and kitchen', receiptFooter: 'See you soon', customerDisplay: { welcomeTitle: 'Karibu', welcomeSubtitle: 'Open every day', thanksTitle: 'Asante' } });
  });
});

describe('Yönetim › Ayarlar', () => {
  it('türetilen değeri gösterir ve hangisinin yazılmadığını söyler; başka alan kaydedilince ad kayda geçmez', async () => {
    const once = await h.ok<Ayar>('patron', 'GET', '/admin/settings');
    expect(once).toMatchObject({ businessName: 'Ornek Magaza', receiptHeader: 'Ornek Magaza', turetilen: ['businessName', 'receiptHeader', 'receiptFooter'] });
    // Bütün formu yeniden gönderen kayıt da
    const sonra = await h.ok<Ayar>('patron', 'PUT', '/admin/settings', { businessName: once.businessName, receiptHeader: once.receiptHeader, receiptFooter: once.receiptFooter, businessPhone: '0700 000 000' });
    expect(sonra).toMatchObject({ businessName: 'Ornek Magaza', businessPhone: '0700 000 000', turetilen: ['businessName', 'receiptHeader', 'receiptFooter'] });
    const kayit = await satirlar();
    expect(['businessName', 'receiptHeader', 'receiptFooter'].filter((k) => kayit.has(k))).toEqual([]);
    await sube('ornek', 'Ornek Yeni Ad');
    expect((await adlar()).ad).toBe('Ornek Yeni Ad');
  });

  it('yazılmamış fiş üstü alanı boştur, ad silik yazıdır: eklenen satır şubenin adını kayda taşımaz; boşaltınca yine yazılmamış sayılır', () => {
    const kaynak = readFileSync(new URL('../src/pages/admin/SettingsAdmin.tsx', import.meta.url), 'utf8');
    const alan = kaynak.slice(kaynak.indexOf("label={t('ayarlar.isletme.fisUstu')}"), kaynak.indexOf("label={t('ayarlar.isletme.fisAlti')}"));
    expect(alan).toContain("value={panelden.receiptHeader ?? (turetildi('receiptHeader') ? '' : s.receiptHeader)}");
    expect(alan).toContain("placeholder={turetildi('receiptHeader') ? (panelden.businessName ?? s.businessName) : undefined}");
    expect(alan).toContain("set({ receiptHeader: !e.target.value && s.turetilen?.includes('receiptHeader') && data.data ? data.data.receiptHeader : e.target.value })");
  });

  it('yazılan ad kaydedilir ve işaret düşer', async () => {
    const s = await h.ok<Ayar>('patron', 'PUT', '/admin/settings', { businessName: 'Kendi Adi' });
    expect(s).toMatchObject({ businessName: 'Kendi Adi', receiptHeader: 'Kendi Adi', turetilen: ['receiptHeader', 'receiptFooter'] });
    expect((await satirlar()).get('businessName')).toBe('Kendi Adi');
  });
});

describe('fişin başlığı', () => {
  // Değişkenle: sunucu tsconfig'i (jsx yok) .tsx'i çözmeye kalkmaz
  const PRINT = '../src/lib/print';
  const baslik = async (p: unknown, businessName: string, receiptHeader: string, branch: { name: string; code: string } | null = null) => {
    const { TestReceipt } = (await import(PRINT)) as { TestReceipt: FC<Record<string, unknown>> };
    const html = renderToStaticMarkup(createElement(TestReceipt, { boot: { profil: p, branch, day: null, settings: { businessName, receiptHeader } }, printer: null }));
    return html.slice(html.indexOf('rc-head'), html.indexOf('rc-title'));
  };

  it('mağazada adın aynısı olan fiş üstü bir kez basılır, ad yoksa boş satır kalmaz; yazılan fiş üstü basılır', async () => {
    expect((await baslik(MAGAZA_PROFILI, 'Ornek Magaza', 'Ornek Magaza')).match(/Ornek Magaza/g)).toHaveLength(1);
    expect(await baslik(MAGAZA_PROFILI, '', '')).not.toMatch(/rc-name|rc-sub/);
    expect(await baslik(MAGAZA_PROFILI, 'Ornek Magaza', 'Bedding and kitchen')).toContain('>Bedding and kitchen</div>');
  });

  it('fiş üstünün ilk satırı mağazanın adıysa ad yinelenmez, altındaki satırlar basılır; adı başka satırda ya da başka adla yazan metin kalır', async () => {
    const iki = await baslik(MAGAZA_PROFILI, 'Ornek Magaza', 'Ornek Magaza \nOpen every day\nOrnek Road 5');
    expect(iki.match(/Ornek Magaza/g)).toHaveLength(1);
    expect(iki).toContain('>Open every day\nOrnek Road 5</div>');
    expect(await baslik(MAGAZA_PROFILI, 'Ornek Magaza', 'Bedding\nOrnek Magaza')).toContain('>Bedding\nOrnek Magaza</div>');
    expect(await baslik(MAGAZA_PROFILI, 'Ornek Magaza', 'Ornek Magaza Outlet')).toContain('>Ornek Magaza Outlet</div>');
    expect(await baslik(undefined, 'Ornek Kafe', 'Ornek Kafe\nHer gün açık')).toContain('>Ornek Kafe\nHer gün açık</div>');
  });

  it('mağazanın adı şubeden geliyorsa şube satırı onu yinelemez: yalnız kod, kod da yoksa satır yok; başka ad yazılır', async () => {
    const [ad, sube] = ['Ornek Magaza', { name: 'Ornek Magaza', code: 'ORN' }];
    const kodlu = await baslik(MAGAZA_PROFILI, ad, ad, sube);
    expect(kodlu.match(/Ornek Magaza/g)).toHaveLength(1);
    expect(kodlu).toContain('>Branch: ORN</div>');
    expect(await baslik(MAGAZA_PROFILI, ad, ad, { ...sube, code: '' })).not.toContain('Branch');
    expect(await baslik(MAGAZA_PROFILI, 'Kendi Adi', '', sube)).toContain('>Branch: Ornek Magaza · ORN</div>');
  });

  it('kafenin fişi ayarındaki gibi kalır', async () => {
    expect((await baslik(undefined, 'Ornek Kafe', 'Ornek Kafe')).match(/Ornek Kafe/g)).toHaveLength(2);
    expect(await baslik(undefined, 'Ornek Kafe', '', { name: 'Ornek Kafe', code: 'ORN' })).toContain('>Şube Ornek Kafe · ORN</div>');
  });
});

describe('profili varsayılan olan kasa (siteye bağlı kafe ve franchise)', () => {
  it('ad, fiş ve müşteri ekranı bugünkü gibi; yanıtta yeni alan yok', async () => {
    await profil(null);
    const { PUBLIC_DEFAULTS, getSettings } = await ayarModulu();
    const s = getSettings();
    for (const k of ['businessName', 'receiptHeader', 'receiptFooter', 'customerDisplay'] as const) expect(s[k]).toEqual(PUBLIC_DEFAULTS[k]);
    const form = await h.ok<Ayar>('patron', 'GET', '/admin/settings');
    expect(form.businessName).toBe(PUBLIC_DEFAULTS.businessName);
    expect(form).not.toHaveProperty('turetilen');
    // Şubenin adını veren kurulum kaydı kafenin adını değiştirmez
    expect((await adlar()).ad).toBe(PUBLIC_DEFAULTS.businessName);
  });
});
