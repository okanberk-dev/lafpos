import { readFileSync } from 'node:fs';
import { createElement, type FC, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Dil, etkinDiliKur } from '@shared/dil';
import { useDil } from '../src/lib/dil';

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
  });

  it('çağrı ekranı: Türkçe şubede Türkçe, İngilizce şubede İngilizce', async () => {
    const pano = { preparing: [], ready: [{ id: 'a', label: '34', readyAt: 0 }] };
    expect(await ikiKisi('PickupBoardPage', [[['pickup-board'], pano]])).toContain('Hazırlanıyor');
    // Dili İngilizce şubede İngilizce; kişinin dili yine sorulmaz
    const ing = await ikiKisi('PickupBoardPage', [[['pickup-board'], { ...pano, dil: 'en' }]]);
    expect(ing).toContain('Preparing');
    expect(ing).not.toContain('Hazırlanıyor');
  });
});

describe('kâğıdın ve müşteri ekranlarının kaynağı kişinin dilini içe aktarmaz', () => {
  // Şubenin dilini alıp metni kuran yardımcılar serbest; ekranın ve kişinin dilini okuyanlar yasak
  const SERBEST = new Set(['fisDili', 'cevir', 'buyuk', 'gecerliDil', 'VARSAYILAN_DIL', 'dilEtiketi', 'Dil', 'DilAnahtari', 'Degerler']);
  it.each(['src/lib/print.tsx', 'src/pages/CustomerDisplayPage.tsx', 'src/pages/PickupBoardPage.tsx', 'src/components/display/CustomerDisplayView.tsx', 'shared/kasa-raporu-metni.ts'])('%s', (dosya) => {
    const kaynak = readFileSync(new URL(`../${dosya}`, import.meta.url), 'utf8');
    for (const m of kaynak.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)) {
      if (!/(^|\/)dil(\/|$|\.)/.test(m[2]!)) continue;
      const adlar = m[1]!.split(',').map((s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!).filter(Boolean);
      expect(adlar.filter((a) => !SERBEST.has(a)), m[2]).toEqual([]);
    }
    expect(kaynak).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+'[^']*\/dil|\buse(Dil|DilDegeri|T)\(|\betkinDil|\bkisiDili/);
  });
});

describe('Kenya mağazasının satış fişleri', async () => void (await import('./fis-kenya.test')));
