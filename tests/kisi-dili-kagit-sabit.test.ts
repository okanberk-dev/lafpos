import { readFileSync } from 'node:fs';
import { createElement, type FC, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Dil, etkinDiliKur } from '@shared/dil';
import type { BootstrapDTO, OrderDTO } from '@shared/types';
import type { PendingLine } from '../src/lib/cart';
import { sayfaDiliniGeriVer, useDil } from '../src/lib/dil';
import { displayOrder } from '../src/lib/estimate';

/**
 * Kâğıt ve müşterinin gördüğü ekran şubenin dilindedir, ekranı kullanan kişinin değil. Fişlerin sabit dosyalarını
 * karşılaştıran takımlar burada ekranını İngilizce gören kişiyle bir kez daha koşar: kafenin fişleri (fis-tr, 16 fiş),
 * Türkiye mağazasınınki (fis-dili-tr), şilinli fişler (fis-kes), tahsilat fişi ve hesap hareketleri (tahsilat-fisi), Kenya
 * mağazasınınki (fis-kenya, fis-kenya-gun-sonu). Aynı takımlar kendi dosyalarında Türkçe gören kişiyle koşar. Müşteri
 * ekranı ve çağrı ekranı iki kişiyle de aynı çizilir. WhatsApp metni: tests/kisi-dili-kafe-sabit.test.ts
 */
const kisiyiUygula = (dil: Dil) => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
// Tahsilat takımının "ekran" bölümü kâğıdı değil personelin ekranını sınar: o Türkçe gören kişiyle başlar
beforeEach((t) => kisiyiUygula(t.task.suite?.name === 'ekran' ? 'tr' : 'en'));
afterEach(() => kisiyiUygula('tr'));

// Takımın kendi hazırlığı (yazdırma anı, para biçimi) kendi bölümünde kalır. Kenya'nınki sonda: içinde modüller yeniden yüklenir
describe('kafenin fişleri', async () => void (await import('./para-sabit.test')));
describe('Türkiye mağazasının fişleri', async () => void (await import('./fis-dili.test')));
describe('Kenya mağazasının gün sonu', async () => void (await import('./fis-gun-sonu-en.test')));
describe('şilinli fişler', async () => void (await import('./para-metinleri.test')));
describe('tahsilat fişi ve hesap hareketleri', async () => void (await import('./tahsilat-fisi.test')));

describe('müşterinin gördüğü ekranlar', () => {
  // Değişkenle: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
  const sayfa = (ad: string): Promise<{ default: FC }> => import(/* @vite-ignore */ `../src/pages/${ad}`);
  const ciz = (ekran: ReactElement, veri: [string[], unknown][]) => {
    const qc = new QueryClient();
    for (const [k, v] of veri) qc.setQueryData(k, v);
    return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, createElement(MemoryRouter, null, ekran)));
  };
  const ikiKisi = async (ad: string, veri: [string[], unknown][] = []) => {
    const { default: Sayfa } = await sayfa(ad);
    kisiyiUygula('tr');
    const tr = ciz(createElement(Sayfa), veri);
    kisiyiUygula('en');
    expect(ciz(createElement(Sayfa), veri)).toBe(tr);
    return tr;
  };

  it('müşteri ekranı: Türkçe şubede Türkçe, İngilizce şubede İngilizce', async () => {
    const ayar = { theme: 'porselen', welcomeTitle: '', welcomeSubtitle: '', thanksTitle: '', messages: [], images: [], qrUrl: '', qrLabel: '', showClock: false, showOptions: true, businessName: 'Deneme' };
    expect(await ikiKisi('CustomerDisplayPage', [[['display-config'], ayar]])).toContain('Hoş geldiniz');
    expect(await ikiKisi('CustomerDisplayPage', [[['display-config'], { ...ayar, dil: 'en' }]])).toContain('Welcome');
    // Ayar daha gelmeden: cihazda bilinen şube dili (burada yok, Türkçe); kişinin dili yine sorulmaz
    expect(await ikiKisi('CustomerDisplayPage')).not.toContain('Welcome');
  });

  it('müşteri ekranına giden adisyon: gönderilmemiş ve gönderilmiş satırın şeker ve kavrumu şubenin dilinde', () => {
    const grup = (id: string, extKey: string, kind: string, ad: string) => ({ id, name: id, extKey, kind, required: true, maxSelect: 1, items: [{ id: `${id}-1`, name: ad, price: 0, isDefault: false, soldOut: false, maxQty: 5 }] });
    const urun = { id: 'p', name: 'Filtre kahve', price: 9000, priceL: null, categoryId: 'k', optionGroupIds: ['seker', 'kavrum'] };
    const boot = { products: [urun], optionGroups: [grup('seker', 'sugar', 'counter', 'Şeker'), grup('kavrum', 'roast', 'single', 'Koyu')], happyHours: [], settings: { sizeLabels: { M: 'Orta', L: 'Büyük' } } } as unknown as BootstrapDTO;
    const kalem = { id: 'i', name: 'Filtre kahve', size: 'TEK', qty: 1, unitPrice: 9000, kdvRate: 10, discount: 0, complimentary: false, voided: false, optionsText: '1 şeker · Koyu kavrum' };
    const order = { items: [kalem], totals: { lineDiscounts: 0, orderDiscount: 0, service: 0 }, total: 9000, paid: 0, serviceRate: 0, discountType: null, discountValue: null } as unknown as OrderDTO;
    const bekleyen = [{ key: 'b', productId: 'p', size: 'TEK', qty: 1, options: [{ itemId: 'seker-1', qty: 2 }, { itemId: 'kavrum-1' }] }] as unknown as PendingLine[];
    const giden = (dil: Dil, b: BootstrapDTO) => {
      kisiyiUygula(dil);
      return displayOrder(b, order, bekleyen, 'Masa 12');
    };
    const turkce = giden('tr', boot);
    expect(turkce!.lines.map((l) => l.options)).toEqual(['1 şeker · Koyu kavrum', '2 şeker · Koyu kavrum']);
    expect(giden('en', boot)).toEqual(turkce);
    const ingilizceSube = { ...boot, profil: { dil: 'en' } } as unknown as BootstrapDTO;
    const ing = giden('tr', ingilizceSube);
    expect(ing!.lines.map((l) => l.options)).toEqual(['sugar × 1 · Koyu roast', 'sugar × 2 · Koyu roast']);
    expect(giden('en', ingilizceSube)).toEqual(ing);
  });

  it('çağrı ekranı: Türkçe şubede Türkçe, İngilizce şubede İngilizce', async () => {
    const pano = { preparing: [], ready: [{ id: 'a', label: '34', readyAt: 0 }] };
    expect(await ikiKisi('PickupBoardPage', [[['pickup-board'], pano]])).toContain('Hazırlanıyor');
    // Dili İngilizce şubede İngilizce; kişinin dili yine sorulmaz
    const ing = await ikiKisi('PickupBoardPage', [[['pickup-board'], { ...pano, dil: 'en' }]]);
    expect(ing).toContain('Preparing');
    expect(ing).not.toContain('Hazırlanıyor');
  });

  it('çağrı ekranında sayfanın dili metinlerinin dili: açan kişinin dili <html lang>’de kalmaz', () => {
    const kaynak = readFileSync(new URL('../src/pages/PickupBoardPage.tsx', import.meta.url), 'utf8');
    expect(kaynak).toMatch(/useLayoutEffect\(\(\) => \{\s*document\.documentElement\.lang = dilEtiketi\(sayfaDili\);\s*\}\);/);
    expect(kaynak).toMatch(/const iletiDili = kapali\(board\.error\) \? board\.error\.data\?\.dil : dil;/);
    // Kapanınca ekranın o anki dili yazılır: sayfa açıkken gelen kişinin dili (açılıştaki değer değil)
    expect(kaynak).toContain('useLayoutEffect(() => sayfaDiliniGeriVer, []);');
    const html = { lang: 'tr' };
    vi.stubGlobal('document', { documentElement: html });
    try {
      for (const [dil, etiket] of [['en', 'en'], ['tr', 'tr']] as const) {
        useDil.setState({ dil });
        html.lang = dil === 'en' ? 'tr' : 'en';
        sayfaDiliniGeriVer();
        expect(html.lang).toMatch(new RegExp(`^${etiket}`));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('kâğıdın ve müşteri ekranlarının kaynağı kişinin dilini içe aktarmaz', () => {
  // Şubenin dilini alıp metni kuran yardımcılar serbest (`sayfaDiliniGeriVer` sayfadan çıkarken çalışır); ekranın ve kişinin
  // dilini okuyanlar yasak
  const SERBEST = new Set(['fisDili', 'cevir', 'buyuk', 'gecerliDil', 'VARSAYILAN_DIL', 'dilEtiketi', 'Dil', 'DilAnahtari', 'Degerler', 'sayfaDiliniGeriVer']);
  // Ayarı daha gelmemiş müşteri ekranı cihazda saklanan şube dilini okur (kişinin ya da cihazın seçimini değil)
  const DOSYADA_SERBEST: Record<string, string[]> = { 'src/pages/CustomerDisplayPage.tsx': ['varsayilanDil'] };
  it.each(['src/lib/print.tsx', 'src/pages/CustomerDisplayPage.tsx', 'src/pages/PickupBoardPage.tsx', 'src/components/display/CustomerDisplayView.tsx', 'shared/kasa-raporu-metni.ts'])('%s', (dosya) => {
    const kaynak = readFileSync(new URL(`../${dosya}`, import.meta.url), 'utf8');
    for (const m of kaynak.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)) {
      if (!/(^|\/)dil(\/|$|\.)/.test(m[2]!)) continue;
      const adlar = m[1]!.split(',').map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!).filter(Boolean);
      expect(adlar.filter((a) => !SERBEST.has(a) && !DOSYADA_SERBEST[dosya]?.includes(a)), m[2]).toEqual([]);
    }
    expect(kaynak).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+'[^']*\/dil|\buse(Dil|DilDegeri|T)\(|\betkinDil|\bkisiDili/);
  });
});

describe('Kenya mağazasının satış fişleri', async () => void (await import('./fis-kenya.test')));
