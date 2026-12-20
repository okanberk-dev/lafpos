import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { demoPanel } from '../api/_kontrol';
import ozet from '../api/demo-ozet.json';
import type { KontrolPaneli } from '@shared/kontrol';
import type { KontrolMenuPaneli, PanelKalem } from '@shared/panel-fiyat';
import type { SubeProfili } from '@shared/profil';

/**
 * AsilPOS Uzaktan'a özgü ekranlar şubenin dilinde (S-08, 2. dilim; docs/07-UZAKTAN-ERISIM.md). Türkçe aynılık: Uzaktan
 * yönetimin sekmeleri (mağaza ve hesap sekmeleri, sayfanın uyarıları, kasa kartı) ve pencereleri Türkçe ekranda
 * çevirmeden ÖNCEKİ kodla (s08-uzaktan-dil-altyapi, a4a3e495) üretilen dosyayla bayt bayt aynı
 * (tests/fixtures/uzaktan-dil-ekranlar-tr.golden.json). Dosya yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/uzaktan-dil-ekranlar.test.ts
 * Veri uydurmadır (örnek görünümün paneli ve menüsü)
 */
const DOSYA = new URL('./fixtures/uzaktan-dil-ekranlar-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

// Pencereler kabukta portalla açılır (sunucu çiziminde portal yok): pencerenin içi yerinde çizilir
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ open, title, subtitle, children, footer }: { open?: boolean; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) =>
    open === false ? null : createElement('div', { role: 'dialog' }, createElement('h2', null, title), createElement('p', null, subtitle), children, footer),
}));

const AN = Date.parse('2026-12-14T21:40:00+03:00');
const DK = 60_000;
const yukle = async <T,>(yol: string) => (await import(/* @vite-ignore */ yol)) as T;
type Props = Record<string, unknown>;
type Bilesen = FC<Props>;

const BOOT = { ...ozet.bootstrap, products: ozet.bootstrap.products.slice(0, 16), serverTime: AN } as unknown as Record<string, unknown>;
const TR_MAGAZA = { v: 1, ulke: 'TR', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2, dil: 'tr', ozellikler: [] } as unknown as SubeProfili;

const SURUM = {
  sabit: { build: 1765000000, surum: '0.78.0', at: AN - 3 * 3_600_000, kim: 'sahip@ornek.example', neden: 'Yazıcı sorunu', donus: true },
  donuldu: true,
  hata: null,
  surumler: [
    { build: 1766000000, surum: '0.79.0', tarih: '2026-12-13T10:00:00Z', not: null, ozet: [], goc: null, menuKipleri: null, menuKipSeviyesi: 0, profilSeviyesi: 0, denetimler: [], engel: null, kurulu: false, kalEngel: null },
    { build: 1765000000, surum: '0.78.0', tarih: '2026-12-10T10:00:00Z', not: null, ozet: [], goc: null, menuKipleri: null, menuKipSeviyesi: 0, profilSeviyesi: 0, denetimler: [{ kod: 'gun', ad: 'Gün kapalı', tamam: false, mesaj: 'Kasada gün açık' }], engel: 'Kasada gün açık', kurulu: true, kalEngel: null },
  ],
};

/** Panelin çeşitleri: sayfanın üstündeki uyarıların her biri ve kasa kartının satırları */
function panel(cesit: string): KontrolPaneli {
  const p = { ...demoPanel(AN), demo: false } as KontrolPaneli;
  const cevrimici = { ...p, kasa: { ...p.kasa!, sonGorulme: AN - DK }, surum: SURUM, kurulum: 'kasa-tuzla' } as unknown as KontrolPaneli;
  switch (cesit) {
    case 'cevrimici':
      return cevrimici;
    case 'ornek':
      return demoPanel(AN);
    case 'izleyici':
      return { ...cevrimici, ben: { eposta: 'izler@ornek.example', rol: 'izleyici' } };
    case 'yonetici':
      return { ...cevrimici, ben: { eposta: 'mudur@ornek.example', rol: 'yonetici' } };
    case 'kasaYok':
      return { ...cevrimici, durum: null, kasa: null };
    case 'eskiKasa':
      return { ...cevrimici, durum: null };
    case 'eskiKasaYonetici':
      return { ...cevrimici, durum: null, ben: { eposta: 'mudur@ornek.example', rol: 'yonetici' } };
    case 'kapali':
      return { ...cevrimici, durum: { ...cevrimici.durum!, acik: false } } as KontrolPaneli;
    case 'yeniKasa':
      return { ...cevrimici, durum: { ...cevrimici.durum!, v: 99 } } as KontrolPaneli;
    case 'cevrimdisi':
      return { ...p, surum: SURUM as unknown as KontrolPaneli['surum'] };
    default:
      throw new Error(cesit);
  }
}

function sorgular(p: KontrolPaneli, boot: Record<string, unknown>, coklu: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, enabled: false } } });
  qc.setQueryData(['bootstrap'], boot);
  qc.setQueryData(['kontrol', 'durum'], p);
  if (coklu)
    qc.setQueryData(['uzaktan', 'dukkanlar'], [
      { id: 'kasa-tuzla', ad: 'Tuzla', at: AN },
      { id: 'kasa-marina', ad: 'Marina', at: AN },
    ]);
  return qc;
}

let KontrolPage: Bilesen;
let pencereler: Record<string, Bilesen>;

async function sayfa(sekme: string, cesit: string, o: { profil?: SubeProfili; coklu?: boolean } = {}) {
  const p = panel(cesit);
  const boot = o.profil ? { ...BOOT, profil: o.profil } : BOOT;
  const qc = sorgular(p, boot, !!o.coklu);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, { initialEntries: [`/uzaktan-yonetim?sekme=${sekme}`] }, createElement(KontrolPage))));
  qc.clear();
  return html;
}

function pencere(ad: string, props: Props, boot: Record<string, unknown> = BOOT) {
  const qc = sorgular(panel('cevrimici'), boot, false);
  const html = renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, createElement(pencereler[ad]!, props))));
  qc.clear();
  return html;
}

const kalem = (o: Partial<PanelKalem>): PanelKalem => ({ id: 'r184', siteMenuId: null, ad: 'Latte', kaynak: 'panel', tekBoy: false, fiyat: { priceMinor: 19_500, priceMinorL: 21_000 }, kendi: true, bekleyen: [], surum: '0123456789ab', can: true, zamanli: 'Bu ürünün fiyatı hemen geçerli olur', ...o });
const menu = (kalemler: PanelKalem[]): KontrolMenuPaneli => ({ ok: true, sube: 'tuzla', subeAdi: 'Tuzla', home: false, now: new Date(AN).toISOString(), isaret: null, kasa: null, yarin0500: new Date(AN + 8 * 3_600_000).toISOString(), yarin0500Etiket: 'Yarın 05:00', kalemler });
const hic = () => undefined;
const kasaUrunu = { id: 'u1', ad: 'Latte', kategoriId: 'k1', kategori: 'Espresso', fiyat: 19_500, fiyatL: 21_000, kdv: 10, posName: 'LATTE', gorsel: null, extSource: null, extId: null, siteMenuId: null, istasyon: null, gizli: false };

/** Sabitlenen çizimler: ad → HTML */
async function cizimler(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const sekme of ['ekip', 'roller', 'menu', 'kasa', 'erisim', 'gecmis', 'hesap']) out[`sayfa:${sekme}:cevrimici`] = await sayfa(sekme, 'cevrimici');
  for (const sekme of ['menu', 'kasa']) {
    out[`sayfa:${sekme}:ornek`] = await sayfa(sekme, 'ornek');
    out[`sayfa:${sekme}:trMagaza`] = await sayfa(sekme, 'cevrimici', { profil: TR_MAGAZA });
    out[`sayfa:${sekme}:coklu`] = await sayfa(sekme, 'cevrimici', { coklu: true });
    out[`sayfa:${sekme}:cevrimdisi`] = await sayfa(sekme, 'cevrimdisi');
  }
  for (const cesit of ['izleyici', 'yonetici', 'kasaYok', 'eskiKasa', 'eskiKasaYonetici', 'kapali', 'yeniKasa']) out[`sayfa:kasa:${cesit}`] = await sayfa('kasa', cesit);

  const fiyatOrtak = { urun: { ad: 'Latte', fiyat: 19_500, fiyatL: 21_000 }, menu: menu([kalem({})]), duzenleyici: 'panel', siteBagli: false, kasaAcik: true, hedef: undefined, panelSube: 'tuzla', sahip: true, onClose: hic };
  out['pencere:fiyat:ikiBoy'] = pencere('FiyatPenceresi', { ...fiyatOrtak, kalem: kalem({}) });
  out['pencere:fiyat:tekBoyBekleyen'] = pencere('FiyatPenceresi', {
    ...fiyatOrtak,
    urun: { ad: 'Espresso', fiyat: 11_000, fiyatL: null },
    kalem: kalem({ ad: 'Espresso', tekBoy: true, fiyat: { priceMinor: 11_000, priceMinorL: 0 }, bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: 12_000, priceMinorL: 0, kim: 'Örnek' }] as never, zamanli: 'Yeni fiyat yarın 05:00’te geçerli olur' }),
  });
  out['pencere:fiyat:site'] = pencere('FiyatPenceresi', { ...fiyatOrtak, duzenleyici: 'site', siteBagli: true, kalem: kalem({ kaynak: 'site', can: false as never }) });
  out['pencere:fiyat:kapali'] = pencere('FiyatPenceresi', { ...fiyatOrtak, kasaAcik: false, sahip: false, kalem: kalem({ kendi: false }) });
  out['pencere:toplu'] = pencere('TopluPenceresi', {
    urunler: [
      { id: 'u1', ad: 'Latte', kategori: 'Espresso', fiyat: 19_500, fiyatL: 21_000, duzenleyici: 'panel', kalem: kalem({}) },
      { id: 'u2', ad: 'Espresso', kategori: 'Espresso', fiyat: 11_000, fiyatL: null, duzenleyici: 'kasa', kalem: null },
    ],
    menu: menu([kalem({})]),
    subeAdi: 'Tuzla',
    hedef: undefined,
    panelSube: 'tuzla',
    sahip: true,
    gonder: async () => undefined,
    tazeYerel: async () => ({ fiyatlar: new Map(), bekleyen: new Set() }),
    onClose: hic,
  });
  out['pencere:gorsel:panel'] = pencere('GorselPenceresi', {
    urun: { id: 'u1', ad: 'Latte', gorsel: 'https://laffogato.net/img/latte.webp', extSource: null },
    duzenleyici: 'panel',
    secenekler: [{ adres: 'https://laffogato.net/img/mocha.webp', ad: 'Mocha' }],
    panelAdresi: 'https://ladmin.laffogato.net/urunler/r184',
    neden: null,
    bekle: false,
    onClose: hic,
    onSave: hic,
  });
  out['pencere:gorsel:kasa'] = pencere('GorselPenceresi', { urun: { id: 'u1', ad: 'Latte', gorsel: null, extSource: null }, duzenleyici: 'kasa', secenekler: [], panelAdresi: null, neden: 'Kasa çevrimdışı', bekle: false, onClose: hic, onSave: hic });
  out['pencere:yerelFiyat'] = pencere('YerelFiyatPenceresi', { urun: kasaUrunu, sube: 'Tuzla', cevrimici: true, hizli: true, bekle: false, onClose: hic, onSave: hic });
  out['pencere:yerelFiyat:cevrimdisi'] = pencere('YerelFiyatPenceresi', { urun: { ...kasaUrunu, fiyatL: null }, sube: undefined, cevrimici: false, hizli: false, bekle: false, onClose: hic, onSave: hic });
  out['pencere:urunEkle'] = pencere('UrunEkle', { altYazi: 'Kasaya eklenir', open: true, onClose: hic, kategoriler: [{ id: 'k1', name: 'Espresso' }], vergi: null, mesgul: false, onSave: hic });
  out['pencere:urunDuzenle'] = pencere('UrunDuzenlePenceresi', { urun: kasaUrunu, kategoriler: [{ id: 'k1', name: 'Espresso', stationId: null }], istasyonlar: [{ id: 's1', name: 'Bar' }], vergi: null, cevrimici: true, hizli: false, bekle: false, onClose: hic, onSave: hic });
  out['pencere:grupYeni'] = pencere('GrupPenceresi', { open: true, yeni: true, onClose: hic, gruplar: [{ id: 'g1', name: 'Süt' }], urunler: [{ id: 'u1', name: 'Latte', hidden: false }], mesgul: false, onYeni: hic, onEkle: hic });
  out['pencere:grupEkle'] = pencere('GrupPenceresi', { open: true, yeni: false, onClose: hic, gruplar: [{ id: 'g1', name: 'Süt' }], urunler: [{ id: 'u1', name: 'Latte', hidden: true }], mesgul: false, onYeni: hic, onEkle: hic });
  out['kart:kapanis'] = pencere('KapanisKarti', { kapanis: { saat: '01:00', otomatik: true, otomatikSaat: 6 }, nedenler: { kapanis: null, otomatik: null }, gonder: async () => ({}), bekleyenVar: true });
  out['kart:kapanis:kapali'] = pencere('KapanisKarti', { kapanis: { saat: null, otomatik: false, otomatikSaat: 6 }, nedenler: { kapanis: 'Kasa çevrimdışı', otomatik: 'Kasa çevrimdışı' }, gonder: async () => ({}), bekleyenVar: false });
  out['kart:acilis'] = pencere('AcilisKarti', { gun: { id: 'g', z: 128, acilis: 150_000, acan: 'Zeynep Aksoy' }, neden: null, gonder: async () => ({}) });
  out['kart:acilis:gunYok'] = pencere('AcilisKarti', { gun: null, neden: 'Kasada gün kapalı', gonder: async () => ({}) });
  for (const kip of ['site', 'karma', 'panel'] as const)
    out[`kart:menuKaynagi:${kip}`] = pencere('MenuKaynagiKarti', { menu: { kip, istenen: null, kilit: false }, nedenler: { dene: null, gec: kip === 'panel' ? 'Menü zaten panelden' : null }, gonder: async () => ({}) });
  out['kart:uzaktanYonetim'] = pencere('UzaktanYonetimKarti', {});
  out['kart:subelerYanYana'] = pencere('SubelerYanYana', { subeler: [{ id: 'kasa-tuzla', ad: 'Tuzla', at: AN }, { id: 'kasa-marina', ad: 'Marina', at: AN }], ara: '' });
  return out;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: AN });
  vi.stubEnv('VITE_ASILPOS_UZAKTAN', '1');
  vi.resetModules();
  ({ default: KontrolPage } = await yukle<{ default: Bilesen }>('../src/pages/kontrol/KontrolPage'));
  const duzen = await yukle<Record<string, Bilesen>>('../src/pages/kontrol/MenuDuzeni');
  const gun = await yukle<Record<string, Bilesen>>('../src/pages/kontrol/KasaGunAyarlari');
  pencereler = {
    FiyatPenceresi: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/FiyatPenceresi')).FiyatPenceresi!,
    TopluPenceresi: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/TopluPenceresi')).TopluPenceresi!,
    GorselPenceresi: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/GorselPenceresi')).GorselPenceresi!,
    YerelFiyatPenceresi: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/YerelFiyatPenceresi')).YerelFiyatPenceresi!,
    UrunEkle: duzen.UrunEkle!,
    UrunDuzenlePenceresi: duzen.UrunDuzenlePenceresi!,
    GrupPenceresi: duzen.GrupPenceresi!,
    KapanisKarti: gun.KapanisKarti!,
    AcilisKarti: gun.AcilisKarti!,
    MenuKaynagiKarti: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/MenuKaynagiKarti')).MenuKaynagiKarti!,
    UzaktanYonetimKarti: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/UzaktanYonetimKarti')).UzaktanYonetimKarti!,
    SubelerYanYana: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/SubelerYanYana')).SubelerYanYana!,
  };
}, 120_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('Türkçe aynılık (çevirmeden önceki kodla bayt bayt)', () => {
  it('Uzaktan yönetimin sekmeleri, uyarıları ve pencereleri Türkçe ekranda dosyayla aynı', async () => {
    const simdi = await cizimler();
    if (URET) {
      writeFileSync(DOSYA, `${JSON.stringify(simdi, null, 1)}\n`);
      return;
    }
    expect(existsSync(DOSYA)).toBe(true);
    const dosya = JSON.parse(readFileSync(DOSYA, 'utf8')) as Record<string, string>;
    expect(Object.keys(simdi)).toEqual(Object.keys(dosya));
    for (const [ad, html] of Object.entries(dosya)) expect(simdi[ad], ad).toBe(html);
  });
});
