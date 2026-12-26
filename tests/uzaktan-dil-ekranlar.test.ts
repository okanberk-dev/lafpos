import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEMO_SURUM, demoPanel } from '../api/_kontrol';
import ozet from '../api/demo-ozet.json';
import type { KontrolPaneli } from '@shared/kontrol';
import type { KontrolMenuPaneli, PanelKalem } from '@shared/panel-fiyat';
import type { SubeProfili } from '@shared/profil';
import type * as yardimci from '../src/pages/kontrol/yardimci';

/**
 * AsilPOS Uzaktan'a özgü ekranlar şubenin dilinde (S-08, 2. dilim; docs/07-UZAKTAN-ERISIM.md). Türkçe aynılık: Uzaktan
 * yönetimin sekmeleri (mağaza ve hesap sekmeleri, sayfanın uyarıları, kasa kartı) ve pencereleri Türkçe ekranda
 * çevirmeden ÖNCEKİ kodla (s08-uzaktan-dil-altyapi, a4a3e495) üretilen dosyayla bayt bayt aynı
 * (tests/fixtures/uzaktan-dil-ekranlar-tr.golden.json). Dosya yalnız bilerek yeniden üretilir:
 * ASILPOS_GOLDEN=1 npx vitest run --project node tests/uzaktan-dil-ekranlar.test.ts
 * Veri uydurmadır (örnek görünümün paneli ve menüsü). Kasa kartındaki "Sürüm …" uygulamanın sürümüne bağlı değil: panelin
 * kasa sürümü dosyanın üretildiği sürümde sabit (`KASA_SURUMU`), sürüm artışı testi düşürmez
 */
const DOSYA = new URL('./fixtures/uzaktan-dil-ekranlar-tr.golden.json', import.meta.url);
const URET = process.env.ASILPOS_GOLDEN === '1';

// Pencereler kabukta portalla açılır (sunucu çiziminde portal yok): pencerenin içi yerinde çizilir
vi.mock('@/components/ui/Modal', () => ({
  Modal: ({ open, title, subtitle, children, footer }: { open?: boolean; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode }) =>
    open === false ? null : createElement('div', { role: 'dialog' }, createElement('h2', null, title), createElement('p', null, subtitle), children, footer),
}));

const AN = Date.parse('2026-12-14T21:40:00+03:00');
/** Panelin kasa sürümü: dosya bu sürümle üretildi; örnek görünümün varsayılanı (`DEMO_SURUM`) her sürümde değişir */
const KASA_SURUMU: string = '0.79.0';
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
  const p = { ...demoPanel(AN, KASA_SURUMU), demo: false } as KontrolPaneli;
  const cevrimici = { ...p, kasa: { ...p.kasa!, sonGorulme: AN - DK }, surum: SURUM, kurulum: 'kasa-tuzla' } as unknown as KontrolPaneli;
  switch (cesit) {
    case 'cevrimici':
      return cevrimici;
    case 'ornek':
      return demoPanel(AN, KASA_SURUMU);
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
    case 'fiyatIzi':
      // Geçmiş'te hemen geçerli panel fiyatı yazımı: "Önceki fiyata dön" düğmesinin ipucu önceki fiyatı yazar
      return {
        ...cevrimici,
        gecmis: [
          { id: 'k_fiyat', tur: 'fiyat.panel', ozet: 'Fiyat: Latte', kim: 'sahip@ornek.example', at: AN - 5 * DK, durum: 'uygulandi', mesaj: null, bitti: AN - 5 * DK, fiyat: { sube: 'tuzla', item: { id: '184' }, ad: 'Latte', onceki: { priceMinor: 30_000, priceMinorL: 0 }, sonraki: { priceMinor: 35_000, priceMinorL: 0 }, hemen: true } },
          ...cevrimici.gecmis,
        ],
      } as KontrolPaneli;
    default:
      throw new Error(cesit);
  }
}

function sorgular(p: KontrolPaneli, boot: Record<string, unknown>, coklu: boolean, menuYaniti?: KontrolMenuPaneli) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, enabled: false } } });
  qc.setQueryData(['bootstrap'], boot);
  qc.setQueryData(['kontrol', 'durum'], p);
  // Menü sekmesinin panel fiyatları (kontrolMenuSorgusu: kurulum, panelin şubesi, dükkân)
  if (menuYaniti) qc.setQueryData(['kontrol', 'menu', p.kurulum ?? '', '', ''], menuYaniti);
  if (coklu)
    qc.setQueryData(['uzaktan', 'dukkanlar'], [
      { id: 'kasa-tuzla', ad: 'Tuzla', at: AN },
      { id: 'kasa-marina', ad: 'Marina', at: AN },
    ]);
  return qc;
}

let KontrolPage: Bilesen;
let pencereler: Record<string, Bilesen>;
let islemNedeni: typeof yardimci.islemNedeni;
let genelNeden: typeof yardimci.genelNeden;

async function sayfa(sekme: string, cesit: string, o: { profil?: SubeProfili; coklu?: boolean; boot?: Record<string, unknown>; menu?: KontrolMenuPaneli } = {}) {
  const p = panel(cesit);
  const boot = o.profil ? { ...(o.boot ?? BOOT), profil: o.profil } : (o.boot ?? BOOT);
  const qc = sorgular(p, boot, !!o.coklu, o.menu);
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
    ...(await yukle<Record<string, Bilesen>>('../src/pages/kontrol/EkipSekmesi')),
    SubelerYanYana: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/SubelerYanYana')).SubelerYanYana!,
    SurumBolumu: (await yukle<Record<string, Bilesen>>('../src/pages/kontrol/SurumBolumu')).SurumBolumu!,
  };
  ({ islemNedeni, genelNeden } = await yukle<typeof yardimci>('../src/pages/kontrol/yardimci'));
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

  it('çizim uygulamanın sürümüne bağlı değil (sürüm artışı dosyayı bozmaz)', async () => {
    const simdi = Object.values(await cizimler()).join('\n');
    expect(simdi).toContain(`Sürüm ${KASA_SURUMU}`);
    if (DEMO_SURUM !== KASA_SURUMU) expect(simdi).not.toContain(DEMO_SURUM);
  });
});

// ─── İngilizce: Kenya mağazası (dil: en) ──────────────────────────────────────────────────────────────────────────

const KE_MAGAZA = { v: 1, ulke: 'KE', isTuru: 'perakende', sektor: 'ev_yasam', paraBirimi: 'KES', yerel: 'en-KE', kesir: 0, dil: 'en', vergi: { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] }, ozellikler: ['barkod'] } as unknown as SubeProfili;
const KE_VERGI = { varsayilan: 'B', kodlar: [{ kod: 'B', oran: 16 }, { kod: 'C', oran: 0 }, { kod: 'A', oran: 0, muaf: true }] };
const TR_HARF = /[çğıöşüÇĞİÖŞÜ]/;
const NB = '\u00a0';
/** Panelden gelen ürün (panelin r184 kalemi): panelde fiyat kasadakinden farklı, yarına bekleyen fiyat var */
const PANEL_URUNU = { ...(BOOT.products as Record<string, unknown>[]).find((x) => x.name === 'Latte')!, siteMenuId: null, extSource: 'panel', extId: 'r184' };
const PANEL_KALEMI = kalem({ fiyat: { priceMinor: 30_000, priceMinorL: 32_000 }, bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: 35_000, priceMinorL: 37_000, kim: 'Örnek' }] as never });
/** Kenya mağazasının açılış verisi: siteye bağlı değil (site kapısı kafede ve Türkiye'de), menü panelden */
const KE_BOOT = { ...BOOT, integrations: { ...(BOOT.integrations as Record<string, unknown>), laffogatoUrl: null, menuKipi: 'panel', anaSube: false } };

/** Çizimin görünen metni ve ekran okuyucunun okuduğu öznitelikler (title, aria-label, placeholder) */
function metinleri(html: string): string {
  const oz = [...html.matchAll(/\s(?:title|aria-label|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  return `${html.replace(/<[^>]+>/g, ' ')} ${oz.join(' ')}`.replace(/&#x27;/g, '’').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
}

/**
 * Türkçe harfli sözcükler; veri (ürün, kategori, kişi adları; sunucunun yazdığı neden ve etiket) ve bilerek Türkçe kalan adlar
 * (Geçmiş, Erişim ve Hesabım sekmeleri hesap ekranıdır, adları İngilizce cümlede de o sekmeyi gösterir) sayılmaz
 */
function turkceKalan(html: string, veri: string): string[] {
  const izinli = new Set(['Geçmiş', 'Erişim', 'Hesabım']);
  const sozcukler = metinleri(html).split(/[\s.,:;()“”"’'·/|→+–—…!?%]+/).filter((s) => TR_HARF.test(s));
  return [...new Set(sozcukler.filter((s) => !izinli.has(s) && !veri.includes(s)))];
}

/** Çizimdeki kafe sözleri, çevresiyle; örnek verinin kendisi (kategori adı, kafenin servis modunu değiştiren geçmiş satırı) sayılmaz */
const kafeSozleri = (out: Record<string, string>): string[] =>
  Object.entries(out).flatMap(([ad, html]) => [...metinleri(html).replace(/\s+/g, ' ').replace(/Matcha Bar|Service mode: Table service/g, '').matchAll(/.{0,30}\b(?:bills?|tables?|bar|barista|menus?|service mode|cafés?|cafes?)\b.{0,30}/gi)].map((m) => `${ad}: ${m[0]}`));

describe('İngilizce: Kenya mağazası seçiliyken Uzaktan yönetim şubenin dilinde', () => {
  let ingilizce: (acik: boolean) => void;
  beforeAll(async () => {
    const { useDil } = await yukle<{ useDil: { getState: () => { setDil: (d: 'tr' | 'en') => void } } }>('../src/lib/dil');
    const { etkinDiliKur } = await yukle<{ etkinDiliKur: (d: 'tr' | 'en') => void }>('../shared/dil/index');
    ingilizce = (acik) => {
      useDil.getState().setDil(acik ? 'en' : 'tr');
      etkinDiliKur(acik ? 'en' : 'tr');
    };
  });
  afterAll(() => ingilizce(false));

  it('Menü ve Kasa sekmeleri, kartları ve pencereleri Türkçe söz bırakmaz (veri ve hesap sekmelerinin adları dışında)', async () => {
    ingilizce(true);
    try {
      // Sürüm kartı bilerek Türkçe (sürüm seçimi Uzaktan'da ve Merkez'de Türkçe, KS34): kartın kendi çizimindeki sözler sayılmaz
      const cesitler = ['cevrimici', 'ornek', 'izleyici', 'yonetici', 'kasaYok', 'eskiKasa', 'kapali', 'yeniKasa', 'cevrimdisi'];
      const surumKarti = cesitler
        .map((c) => panel(c))
        .map((p) => pencere('SurumBolumu', { kap: 'kart', panel: p, neden: (tur: string) => islemNedeni(p, tur as never), genel: genelNeden(p), gonder: async () => ({}) }))
        .map(metinleri);
      const veri = JSON.stringify([BOOT, demoPanel(AN), SURUM, kasaUrunu, menu([kalem({})]), surumKarti]);
      const out: Record<string, string> = {};
      const kePencere = (ad: string, props: Props) => pencere(ad, props, { ...BOOT, profil: KE_MAGAZA });
      for (const sekme of ['menu', 'kasa']) {
        for (const cesit of cesitler) out[`sayfa:${sekme}:${cesit}`] = await sayfa(sekme, cesit, { profil: KE_MAGAZA, boot: KE_BOOT });
        out[`sayfa:${sekme}:coklu`] = await sayfa(sekme, 'cevrimici', { profil: KE_MAGAZA, boot: KE_BOOT, coklu: true });
      }
      const fiyatOrtak = { urun: { ad: 'Latte', fiyat: 19_500, fiyatL: 21_000 }, menu: menu([kalem({})]), duzenleyici: 'panel', siteBagli: false, kasaAcik: true, hedef: undefined, panelSube: 'tuzla', sahip: true, onClose: hic };
      out['pencere:fiyat'] = kePencere('FiyatPenceresi', { ...fiyatOrtak, kalem: kalem({ zamanli: true, bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: 21_000, priceMinorL: 0, kim: 'x' }] as never }) });
      out['pencere:fiyat:kapali'] = kePencere('FiyatPenceresi', { ...fiyatOrtak, kasaAcik: false, sahip: false, kalem: kalem({ kendi: false }) });
      out['pencere:toplu'] = kePencere('TopluPenceresi', {
        urunler: [
          { id: 'u1', ad: 'Latte', fiyat: 19_500, fiyatL: 21_000, kalem: kalem({}), yerel: false, engel: null },
          { id: 'u2', ad: 'Espresso', fiyat: 11_000, fiyatL: null, kalem: null, yerel: true, engel: null },
        ],
        menu: menu([kalem({})]),
        subeAdi: 'Nairobi',
        hedef: undefined,
        panelSube: 'tuzla',
        sahip: false,
        gonder: async () => undefined,
        tazeYerel: async () => ({ fiyatlar: new Map(), bekleyen: new Set() }),
        onClose: hic,
      });
      out['pencere:gorsel:panel'] = kePencere('GorselPenceresi', { urun: { id: 'u1', ad: 'Latte', gorsel: null, extSource: 'panel' }, duzenleyici: 'panel', secenekler: [], panelAdresi: 'https://ladmin.laffogato.net/urunler/r184', neden: null, bekle: false, onClose: hic, onSave: hic });
      out['pencere:gorsel:kasa'] = kePencere('GorselPenceresi', { urun: { id: 'u1', ad: 'Latte', gorsel: 'https://laffogato.net/img/latte.webp', extSource: null }, duzenleyici: 'kasa', secenekler: [{ adres: 'https://laffogato.net/img/mocha.webp', ad: 'Mocha' }], panelAdresi: null, neden: null, bekle: false, onClose: hic, onSave: hic });
      out['pencere:yerelFiyat'] = kePencere('YerelFiyatPenceresi', { urun: kasaUrunu, sube: 'Nairobi', cevrimici: true, hizli: true, bekle: false, onClose: hic, onSave: hic });
      out['pencere:yerelFiyat:cevrimdisi'] = kePencere('YerelFiyatPenceresi', { urun: { ...kasaUrunu, fiyatL: null }, sube: undefined, cevrimici: false, hizli: false, bekle: false, onClose: hic, onSave: hic });
      out['pencere:urunEkle'] = kePencere('UrunEkle', { altYazi: '', open: true, onClose: hic, kategoriler: [{ id: 'k1', name: 'Espresso' }], vergi: KE_VERGI, mesgul: false, onSave: hic });
      out['pencere:urunDuzenle'] = kePencere('UrunDuzenlePenceresi', { urun: { ...kasaUrunu, vergiKodu: 'B', kdv: 16 }, kategoriler: [{ id: 'k1', name: 'Espresso', stationId: null }], istasyonlar: [{ id: 's1', name: 'Store room' }], vergi: KE_VERGI, cevrimici: false, hizli: false, bekle: false, onClose: hic, onSave: hic });
      out['pencere:grupYeni'] = kePencere('GrupPenceresi', { open: true, yeni: true, onClose: hic, gruplar: [], urunler: [{ id: 'u1', name: 'Latte', hidden: false }], mesgul: false, onYeni: hic, onEkle: hic });
      out['pencere:grupEkle'] = kePencere('GrupPenceresi', { open: true, yeni: false, onClose: hic, gruplar: [{ id: 'g1', name: 'Milk' }], urunler: [], mesgul: false, onYeni: hic, onEkle: hic });
      out['kart:kapanis'] = kePencere('KapanisKarti', { kapanis: { saat: '01:00', otomatik: true, otomatikSaat: 6 }, nedenler: { kapanis: null, otomatik: null }, gonder: async () => ({}), bekleyenVar: true });
      out['kart:kapanis:kapali'] = kePencere('KapanisKarti', { kapanis: { saat: null, otomatik: false, otomatikSaat: 6 }, nedenler: { kapanis: null, otomatik: null }, gonder: async () => ({}), bekleyenVar: false });
      out['kart:acilis'] = kePencere('AcilisKarti', { gun: { id: 'g', z: 128, acilis: 150_000, acan: 'Wanjiru' }, neden: null, gonder: async () => ({}) });
      out['kart:acilis:gunYok'] = kePencere('AcilisKarti', { gun: null, neden: null, gonder: async () => ({}) });
      for (const kip of ['karma', 'panel'] as const) out[`kart:menuKaynagi:${kip}`] = kePencere('MenuKaynagiKarti', { menu: { kip, istenen: kip === 'panel' ? 'panel' : null, kilit: kip === 'panel' }, nedenler: { dene: null, gec: null }, gonder: async () => ({}) });
      out['kart:uzaktanYonetim'] = kePencere('UzaktanYonetimKarti', {});
      out['kart:subelerYanYana'] = kePencere('SubelerYanYana', { subeler: [{ id: 'kasa-nairobi', ad: 'Nairobi', at: AN }, { id: 'kasa-mombasa', ad: 'Mombasa', at: AN }], ara: '' });

      const kalan = Object.entries(out)
        .map(([ad, html]) => [ad, turkceKalan(html, veri)] as const)
        .filter(([, s]) => s.length);
      expect(kalan).toEqual([]);
      // Mağazada ürün ve satış denir (K2-10): masa, bar, adisyon ve menü sözü geçmez
      expect(kafeSozleri(out)).toEqual([]);
      // Gerçekten İngilizce: sekme adları ve birkaç kart başlığı
      expect(metinleri(out['sayfa:menu:cevrimici']!)).toContain('On sale and sold out');
      expect(metinleri(out['sayfa:kasa:cevrimici']!)).toContain('End of day and update');
      expect(metinleri(out['pencere:urunDuzenle']!)).toContain('Exempt · A');
      expect(metinleri(out['kart:kapanis']!)).toContain('01:00 (night)');
    } finally {
      ingilizce(false);
    }
  });

  it('hesap sekmeleri hesabın dili İngilizceyken: Türkçe söz ve kafe sözü yok, rol adı mağazanınki (K2-11)', async () => {
    const { useDil } = await yukle<typeof import('../src/lib/dil')>('../src/lib/dil');
    ingilizce(true);
    useDil.setState({ hesap: 'en' });
    try {
      const veri = JSON.stringify([demoPanel(AN), SURUM, BOOT]);
      const out: Record<string, string> = {};
      for (const sekme of ['ekip', 'roller', 'erisim', 'gecmis', 'hesap'])
        for (const cesit of ['cevrimici', 'yonetici', 'izleyici']) out[`sayfa:${sekme}:${cesit}`] = await sayfa(sekme, cesit, { profil: KE_MAGAZA, boot: KE_BOOT });
      out['pencere:ekle'] = pencere('EkleFormu', { uyeRol: 'sahip', durum: panel('cevrimici').durum, gonder: async () => ({}), onClose: hic }, { ...KE_BOOT, profil: KE_MAGAZA });
      out['pencere:duzenle'] = pencere('DuzenleFormu', { uyeRol: 'sahip', kisi: { ...panel('cevrimici').durum!.personel[0]!, rol: 'kasiyer' }, gonder: async () => ({}), onClose: hic }, { ...KE_BOOT, profil: KE_MAGAZA });
      expect(Object.entries(out).map(([ad, html]) => [ad, turkceKalan(html, veri)] as const).filter(([, x]) => x.length)).toEqual([]);
      expect(kafeSozleri(out)).toEqual([]);
      expect(metinleri(out['pencere:duzenle']!)).toContain('Cashier');
      expect(metinleri(await sayfa('ekip', 'cevrimici', {}))).toContain('Cashier / Barista');
    } finally {
      useDil.setState({ hesap: 'tr' });
      ingilizce(false);
    }
  });

  it('Menü listesinin panel fiyat cümleleri ve Geçmiş’in önceki fiyatı şubenin parasıyla: şilinli mağazada ₺ yok', async () => {
    const { paraAyarla } = await yukle<typeof import('../shared/money')>('../shared/money');
    ingilizce(true);
    paraAyarla(KE_MAGAZA);
    try {
      const html = await sayfa('menu', 'cevrimici', { profil: KE_MAGAZA, boot: { ...KE_BOOT, products: [PANEL_URUNU] }, menu: menu([PANEL_KALEMI]) });
      const metin = metinleri(html);
      expect(metin).toContain(`In the panel now M KES${NB}300 · L KES${NB}320`);
      expect(metin).toContain(`Waiting in the panel M KES${NB}350 · L KES${NB}370 (from`);
      expect(html).not.toContain('₺');
      const gecmis = await sayfa('gecmis', 'fiyatIzi', { profil: KE_MAGAZA, boot: KE_BOOT });
      expect(gecmis).toContain(`title="Pencere KES${NB}300 ile açılır; gönderince yeni bir yazım olur"`);
      expect(gecmis).not.toContain('₺');
    } finally {
      paraAyarla(null);
      ingilizce(false);
    }
  });

  it('hesap sekmeleri (Ekip, Roller, Erişim, Geçmiş, Hesabım) İngilizce şubede de Türkçe kalır', async () => {
    ingilizce(true);
    try {
      const dosya = JSON.parse(readFileSync(DOSYA, 'utf8')) as Record<string, string>;
      for (const sekme of ['ekip', 'roller', 'erisim', 'gecmis', 'hesap']) {
        const en = await sayfa(sekme, 'cevrimici', { profil: KE_MAGAZA });
        // Sekmenin içi (tabpanel) Türkçe çizimdekiyle aynı; çerçeve (başlık, sekme şeridi) şubenin dilinde
        const ic = (h: string) => h.slice(h.indexOf('role="tabpanel"'));
        expect(ic(en), sekme).toBe(ic(dosya[`sayfa:${sekme}:cevrimici`]!));
      }
    } finally {
      ingilizce(false);
    }
  });
});

describe('Ekip penceresinin rolleri seçili kasanınki', () => {
  it('mağazada garson ve bar rolü yok, yeni kişi kasiyer başlar; kayıtlı rol durur; kafede hepsi, garsonla', () => {
    const p = panel('cevrimici');
    const roller = (html: string) => {
      const kutu = html.match(/<select[\s\S]*?<\/select>/)![0];
      return { secili: kutu.match(/<option value="(\w+)" selected=""/)?.[1], hepsi: [...kutu.matchAll(/<option value="(\w+)"/g)].map((m) => m[1]) };
    };
    const ekle = (profil?: SubeProfili) => roller(pencere('EkleFormu', { uyeRol: 'sahip', durum: p.durum, gonder: async () => ({}), onClose: hic }, { ...BOOT, ...(profil ? { profil } : {}) }));
    const duzenle = (rol: string, profil?: SubeProfili) => roller(pencere('DuzenleFormu', { uyeRol: 'sahip', kisi: { ...p.durum!.personel[0]!, rol }, gonder: async () => ({}), onClose: hic }, { ...BOOT, ...(profil ? { profil } : {}) }));
    const magaza = ['patron', 'mudur', 'kasiyer', 'kurye'];
    for (const profil of [KE_MAGAZA, TR_MAGAZA]) {
      expect(ekle(profil)).toEqual({ secili: 'kasiyer', hepsi: magaza });
      expect(duzenle('kasiyer', profil)).toEqual({ secili: 'kasiyer', hepsi: magaza });
      expect(duzenle('garson', profil)).toEqual({ secili: 'garson', hepsi: ['patron', 'mudur', 'kasiyer', 'garson', 'kurye'] });
    }
    const kafe = ['patron', 'mudur', 'kasiyer', 'garson', 'mutfak', 'kurye'];
    expect(ekle()).toEqual({ secili: 'garson', hepsi: kafe });
    expect(duzenle('mutfak')).toEqual({ secili: 'mutfak', hepsi: kafe });
  });
});

describe('Türkiye kasasında fiyat cümleleri bugünkü yazımla (para biçimi verilse de)', () => {
  it('Menü listesinin satırı ve Geçmiş’in ipucu para verilmeyen eski çağrının metniyle aynı', async () => {
    const { paraAyarla, paraBicimi } = await yukle<typeof import('../shared/money')>('../shared/money');
    const { fiyatSatiri } = await yukle<typeof import('../shared/panel-fiyat')>('../shared/panel-fiyat');
    // Saf: Türk lirasının her biçimi (profilsiz kafe, Türkiye mağazası) para verilmemiş çağrıyla aynı
    const kalemler = [
      PANEL_KALEMI,
      kalem({}),
      kalem({ tekBoy: true, fiyat: { priceMinor: 12_050, priceMinorL: 0 }, bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: 12_500, priceMinorL: 0, kim: 'x' }] as never }),
      kalem({ bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: null, priceMinorL: 0, kim: 'x' }] as never }),
      kalem({ bekleyen: [{ effectiveFrom: '2026-12-15T02:00:00Z', priceMinor: 20_000, priceMinorL: 0, kim: 'x' }] as never }),
    ];
    for (const para of [paraBicimi(null), paraBicimi(TR_MAGAZA)])
      for (const k of kalemler)
        for (const acik of [true, false]) {
          const kasa = { fiyat: 19_500, fiyatL: k.tekBoy ? null : 21_000 };
          expect(fiyatSatiri(kasa, k, acik, AN, para, 'tr')).toEqual(fiyatSatiri(kasa, k, acik, AN, undefined, 'tr'));
        }
    // Çizim: Tuzla (profilsiz) ve Türkiye mağazası; satırda "₺" ile bugünkü cümle
    const eski = fiyatSatiri({ fiyat: 19_500, fiyatL: 21_000 }, PANEL_KALEMI, true, AN, undefined, 'tr');
    expect(eski.paneldeSimdi).toBe('Panelde şu an M 300 ₺ · L 320 ₺');
    for (const profil of [undefined, TR_MAGAZA]) {
      paraAyarla(profil ?? null);
      try {
        const metin = metinleri(await sayfa('menu', 'cevrimici', { profil, boot: { ...BOOT, products: [PANEL_URUNU] }, menu: menu([PANEL_KALEMI]) }));
        for (const x of [eski.paneldeSimdi, eski.bekleyen, eski.durum]) expect(metin).toContain(x);
        const gecmis = await sayfa('gecmis', 'fiyatIzi', { profil });
        expect(gecmis).toContain('title="Pencere 300 ₺ ile açılır; gönderince yeni bir yazım olur"');
      } finally {
        paraAyarla(null);
      }
    }
  });
});

describe('İşlemin duyurusu: bilerek Türkçe ekranın işlemi Türkçe, mağaza işlemi şubenin dilinde', () => {
  it('hesap sekmelerinin ve Sürüm kartının işlemi İngilizce şubede de Türkçe duyurulur; öteki şubenin dilinde', async () => {
    const { cevir } = await import('@shared/dil');
    const { KOMUT_TURLERI } = await import('@shared/kontrol');
    const y = await yukle<typeof yardimci>('../src/pages/kontrol/yardimci');
    const enT: yardimci.Ceviri = (k, d) => cevir('en', k, d);
    const trT: yardimci.Ceviri = (k, d) => cevir('tr', k, d);
    expect([...y.TURKCE_DUYURULAN].sort()).toEqual(['personel.duzenle', 'personel.ekle', 'personel.pin', 'rol.yetki', 'surum.donus', 'surum.sabit']);
    for (const tur of KOMUT_TURLERI) {
      const sira = y.siraMetni(tur, true, false, y.duyuruCevirisi(tur, enT)).metin;
      expect(sira, tur).toBe(y.TURKCE_DUYURULAN.has(tur) ? 'Sıraya alındı; kasa en geç 5 dakikada uygular' : 'Queued; the till applies it within 5 minutes');
      // Türkçe ekranda bugünkü metin, türü ne olursa olsun
      expect(y.siraMetni(tur, false, false, y.duyuruCevirisi(tur, trT))).toEqual(y.siraMetni(tur, false));
    }
    // Sürüm kartı (Türkçe onaydan sonra): kasa çevrimdışıyken de Türkçe
    expect(y.siraMetni('surum.sabit', false, false, y.duyuruCevirisi('surum.sabit', enT)).metin).toMatch(/^Sıraya alındı\. Kasa şu an çevrimdışı: sürüm seçimi/);

    // Kasadaki sonuç: komut özeti ve ret iletisi sunucunun metni, olduğu gibi
    const g = (tur: string, durum: string, ozet: string, mesaj: string | null = null) => ({ tur, durum, ozet, mesaj }) as Parameters<typeof y.sonucDuyurusu>[0];
    expect(y.sonucDuyurusu(g('personel.pin', 'uygulandi', 'PIN değiştir: Ayşe Şahin'), enT)).toEqual({ ton: 'ok', bildirim: 'Kasada uygulandı: PIN değiştir: Ayşe Şahin', duyuru: 'Uygulandı: PIN değiştir: Ayşe Şahin' });
    expect(y.sonucDuyurusu(g('surum.sabit', 'reddedildi', 'Sürüm: 0.79.0', 'Kasada gün açık'), enT)).toEqual({ ton: 'err', bildirim: 'Reddedildi: Sürüm: 0.79.0. Kasada gün açık', duyuru: 'Reddedildi: Sürüm: 0.79.0. Kasada gün açık' });
    expect(y.sonucDuyurusu(g('urun.satis', 'uygulandi', 'Tükendi: Kikoy'), enT)).toEqual({ ton: 'ok', bildirim: 'Applied on the till: Tükendi: Kikoy', duyuru: 'Applied: Tükendi: Kikoy' });
    expect(y.sonucDuyurusu(g('gun.sonu', 'reddedildi', 'Gün sonu', 'Açık adisyon var'), enT)).toEqual({ ton: 'err', bildirim: 'Refused: Gün sonu. Açık adisyon var', duyuru: 'Refused: Gün sonu. Açık adisyon var' });
    for (const durum of ['iptal', 'bekliyor']) expect(y.sonucDuyurusu(g('urun.satis', durum, 'Tükendi: Kikoy'), enT)).toBeNull();
    // Türkçe ekranda bugünkü metin (önceki kodun kurduğu cümle)
    for (const tur of [...KOMUT_TURLERI, 'fiyat.panel', 'kasa.panel']) {
      expect(y.sonucDuyurusu(g(tur, 'uygulandi', 'Özet'), trT)).toEqual({ ton: 'ok', bildirim: 'Kasada uygulandı: Özet', duyuru: 'Uygulandı: Özet' });
      expect(y.sonucDuyurusu(g(tur, 'reddedildi', 'Özet', null), trT)).toEqual({ ton: 'err', bildirim: 'Reddedildi: Özet', duyuru: 'Reddedildi: Özet' });
    }
    // Sayfa sıraya girişi ve sonucu bu iki yardımcıyla duyurur (Sürüm kartı sayfanın `gonder`'ini alır)
    const kaynak = readFileSync(new URL('../src/pages/kontrol/KontrolPage.tsx', import.meta.url), 'utf8');
    expect(kaynak).toContain('const tt = duyuruCevirisi(istek.tur, ekranT);');
    expect(kaynak).toContain('siraMetni(istek.tur, kasaCevrimici(panelKasa?.sonGorulme, Date.now()), hizli, tt)');
    expect(kaynak).toContain('const sonuc = sonucDuyurusu(g, t);');
    expect(kaynak).not.toContain("t('kontrol.sonuc.");
  });
});

describe('Uzaktan yönetimin sözlüğü', () => {
  it('Türkçe karşılıklar ortak sabitlerle aynı; İngilizcede Türkçe harf yok (hesap sekmelerinin adları dışında)', async () => {
    const { cevir } = await import('@shared/dil');
    const tr = (await import('@shared/dil/tr')).tr as Record<string, string>;
    const en = (await import('@shared/dil/en')).en as Record<string, string>;
    const pf = await import('@shared/panel-fiyat');
    const ko = await import('@shared/kontrol');
    const { MENU_GECIS_ADLARI } = await import('@shared/terimler');
    const { ASIL_PANELI } = await import('@shared/urun-kaynagi');
    const { PAYLASILAN_NOTU } = await yukle<typeof yardimci>('../src/pages/kontrol/yardimci');
    const ayni: [string, string][] = [
      ['kontrol.sure.hizli', pf.KOMUT_GECIS_HIZLI],
      ['kontrol.sure.eski', pf.KOMUT_GECIS_ESKI],
      ['kontrol.fiyat.kasaKapali', pf.KASA_KAPALI_METNI],
      ['kontrol.fiyat.panelSuresi', pf.PANEL_GECIS_SURESI],
      ['kontrol.fiyat.kaynakIpucu', pf.KAYNAK_IPUCU],
      ['kontrol.fiyat.karsiligiYok', pf.PANELDE_KARSILIGI_YOK],
      ['kontrol.menuAdi.dene', MENU_GECIS_ADLARI.dene],
      ['kontrol.menuAdi.gec', MENU_GECIS_ADLARI.gec],
      ['kontrol.menuAdi.geri', MENU_GECIS_ADLARI.geri],
      ['kontrol.menuMetni.panelYeri', ASIL_PANELI],
      ['kontrol.neden.kasaUrunuSahip', ko.KASA_URUNU_YALNIZ_SAHIP],
      ['kontrol.kapanis.otomatikSahip', ko.OTOMATIK_GUN_SONU_YALNIZ_SAHIP],
      ['kontrol.menuKaynagi.gecisSahip', ko.MENU_GECIS_YALNIZ_SAHIP],
      ['kontrol.paylasilanNotu', PAYLASILAN_NOTU],
    ];
    for (const [anahtar, metin] of ayni) expect(tr[anahtar], anahtar).toBe(metin);
    // Siteye bağlı kasanın Menüyü düzenle metinleri: Türkçesi ortak yardımcının metni, İngilizcesi Türkçesiz
    const { siteUrunuDuzenlemeNotu } = await import('@shared/urun-kaynagi');
    const { uzaktanMenuMetinleri } = await yukle<typeof yardimci>('../src/pages/kontrol/yardimci');
    for (const menuKipi of ['karma', 'panel', undefined] as const) {
      expect(uzaktanMenuMetinleri({ laffogatoUrl: 'https://laffogato.net', menuKipi }).kaynak).toBe(siteUrunuDuzenlemeNotu(menuKipi));
      const ing = uzaktanMenuMetinleri({ laffogatoUrl: 'https://laffogato.net', menuKipi }, (k, d) => cevir('en', k, d));
      expect(Object.values(ing).join(' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
    }

    const izinli = new Set(['Geçmiş', 'Erişim']);
    const anahtarlar = Object.keys(en).filter((k) => k.startsWith('kontrol.') || k.startsWith('uzaktan.'));
    expect(anahtarlar.length).toBeGreaterThan(300);
    for (const k of anahtarlar) {
      expect(tr[k], k).toBeTypeOf('string');
      const kalan = (en[k].match(/[\p{L}’']+/gu) ?? []).filter((s) => /[çğıöşüÇĞİÖŞÜ]/.test(s) && !izinli.has(s));
      expect(kalan, `${k}: ${en[k]}`).toEqual([]);
    }

    // Sayfa başlığı: "Tümü" kişinin dilinde (K4), Türkçesi bugünkü metin; mağazada şubenin dilinde, Türkçede bugünkü metin
    const { remoteTitle } = await import('../src/lib/remote');
    const enT = (k: Parameters<typeof cevir>[1], d?: Parameters<typeof cevir>[2]) => cevir('en', k, d);
    const trT = (k: Parameters<typeof cevir>[1], d?: Parameters<typeof cevir>[2]) => cevir('tr', k, d);
    const sube = { id: 'ke01', ad: 'Westlands' } as never;
    expect(remoteTitle(true, true, null, trT)).toBe('Tümü · AsilPOS Uzaktan');
    expect(remoteTitle(true, true, null, enT)).toBe('All branches · AsilPOS Uzaktan');
    expect(remoteTitle(true, false, sube, trT)).toBe('Westlands · AsilPOS Uzaktan');
    expect(remoteTitle(true, false, null, trT)).toBe('Şube · AsilPOS Uzaktan');
    expect(remoteTitle(true, false, sube, enT)).toBe('Westlands · AsilPOS Uzaktan');
    // Adı gelmemiş şube de ekranın dilinde
    const adsiz = { id: '3f2a9c', ad: null } as never;
    expect(remoteTitle(true, false, adsiz, trT)).toBe('Şube 3f2a · AsilPOS Uzaktan');
    expect(remoteTitle(true, false, adsiz, enT)).toBe('Branch 3f2a · AsilPOS Uzaktan');
    // Ürünün adı çevrilmez: İngilizcede de her yerde "AsilPOS Uzaktan" (sekme başlığı, Tümü, bağlantı ve iki adım metinleri)
    expect(Object.entries(en).filter(([, v]) => /AsilPOS Remote/.test(v))).toEqual([]);
    expect(remoteTitle(false, false, sube, enT)).toBeNull();
    expect(tr['uzaktan.acilis.kurulum']).toBe('Kafeye bağlanılıyor');
    expect(tr['uzaktan.acilis.veri']).toBe('Kafenin son durumu alınıyor');
    expect(tr['uzaktan.cikis']).toBe('Çıkış');
  });
});
