import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import { etiketEn, etiketTr } from '@shared/dil/etiket';
import type { AtlananDTO, EtiketCihaziDTO, EtiketEkraniDTO, EtiketIsiDTO, EtiketYaziciDurumuDTO } from '@shared/etiket-ekrani';

/** Etiket bas ekranının kartları ve metinleri: kişinin ne yapacağını söyleyen cümle o kişinin yapabildiği iştir */
const kok = join(__dirname, '..');
const oku = (p: string) => readFileSync(join(kok, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yukle = (p: string): Promise<any> => import(/* @vite-ignore */ join(kok, p));
const { IsKarti } = (await yukle('src/components/etiket/IsKarti.tsx')) as { IsKarti: FC<Record<string, unknown>> };
const { YaziciKarti } = (await yukle('src/components/etiket/YaziciKarti.tsx')) as { YaziciKarti: FC<Record<string, unknown>> };
const { EtiketSatirlari } = (await yukle('src/components/etiket/EtiketSatirlari.tsx')) as { EtiketSatirlari: FC<Record<string, unknown>> };
const { useDil } = (await yukle('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const ciz = (C: FC<Record<string, unknown>>, p: Record<string, unknown>) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(C, p)))
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
afterEach(() => useDil.setState({ dil: 'tr' }));

const IS: EtiketIsiDTO = { id: 'i', at: Date.UTC(2026, 11, 24, 9, 5), asama: 'bitti', neden: null, gonderilen: 6, toplam: 6, sonEtiketSorulur: false, iptalEdiliyor: false, atlanan: [], satirlar: [{ productId: 'a', kopya: 5, eski: false }] };
const is = (o: Partial<EtiketIsiDTO> = {}, ayarlar = true) => ciz(IsKarti, { is: { ...IS, ...o }, yarim: false, ayarlar });
const atlanan = (o: Partial<AtlananDTO>): AtlananDTO => ({ productId: 'a', ad: 'Yastık', neden: 'degisti', gonderilen: 0, ...o });

describe('baskı işinin kartı', () => {
  it('kapanan işte tarih ve Kapat var, süren işte yok', () => {
    expect(is()).toMatch(/24[./]12[./]2026,? 12:05/);
    expect(is()).toContain('aria-label="Kapat"');
    const suren = is({ asama: 'suruyor' });
    expect(suren).not.toContain('2026');
    expect(suren).not.toContain('aria-label="Kapat"');
    expect(is({ asama: 'yarida' })).not.toContain('aria-label="Kapat"');
  });

  it('kâğıt bitince ayar yetkisi olmayana hizalama düğmesi söylenmez', () => {
    const o = { asama: 'bekliyor', neden: 'kagit' } as const;
    expect(is(o)).toContain(etiketTr['etiket.is.bekle.kagit']);
    expect(is(o)).toContain(tr['etiket.yazici.hizala']);
    expect(is(o, false)).toContain(etiketTr['etiket.is.bekle.kagit.yetkisiz']);
    expect(is(o, false)).not.toContain(tr['etiket.yazici.hizala']);
  });

  it('eski fiyatla çıkan etiketler sayısıyla yazar; fiyatı değişenler ayrıca listeye eklenir', () => {
    const cikan = is({ atlanan: [atlanan({ gonderilen: 5 })] });
    expect(cikan).toContain(etiketTr['etiket.is.eskiKalan']);
    expect(cikan).toContain('Yastık: 5 etiket');
    expect(cikan).not.toContain(etiketTr['etiket.is.degisen']);
    expect(cikan).toContain(etiketTr['etiket.is.degisenEkle']);
    expect(is({ atlanan: [atlanan({})] })).toContain(etiketTr['etiket.is.degisen']);
    expect(is({ atlanan: [atlanan({ neden: 'yok' })] })).not.toContain(etiketTr['etiket.is.degisenEkle']);
  });
});

const CIHAZ: EtiketCihaziDTO = { yol: 'u', ad: 'Ornek ET-9', sinif: 'bilinmiyor', neden: null, engel: null, bagli: false };
const YAZICI: EtiketYaziciDurumuDTO = { kopru: 'hazir', sanal: false, bagli: null, kopuk: null, dil: null, dilSorulur: false, yarim: false, deneme: null, cihazlar: [CIHAZ], fisPenceresi: false, fisYazicisiYok: false };
const yazici = (o: Partial<EtiketYaziciDurumuDTO>, ayarlar = true, isi: EtiketIsiDTO | null = null) => {
  const ekran: EtiketEkraniDTO = { yazici: { ...YAZICI, ...o }, ayar: { rulo: '50x30', sag: 0, asagi: 0, ters: false, koyuluk: 'normal', surum: 1 }, is: isi, urunlerAlindi: null, gunAcik: true };
  return ciz(YaziciKarti, { ekran, ayarlar, etiket: null });
};

describe('yazıcı kartı', () => {
  it('seçilebilecek yazıcı takılıyken kablo değil seçim söylenir; yetkisi olmayana yalnız kimin bağlayacağı', () => {
    expect(yazici({})).toContain(etiketTr['etiket.yazici.secin']);
    expect(yazici({})).not.toContain(etiketTr['etiket.yazici.yok']);
    expect(yazici({}, false)).toContain(etiketTr['etiket.yazici.ayarYetkisi']);
    expect(yazici({}, false)).not.toMatch(/kablosunu|listeden/);
    // Yalnız fiş yazıcısı takılı: seçilecek yazıcı yok
    const fis = { cihazlar: [{ ...CIHAZ, sinif: 'fis' as const }] };
    for (const a of [true, false]) expect(yazici(fis, a)).toContain(etiketTr['etiket.yazici.yok']);
    expect(yazici(fis, false)).not.toContain(etiketTr['etiket.yazici.ayarYetkisi']);
  });

  it('dili bilinmeyen yazıcıda deneme etiketi yalnız basabilene söylenir', () => {
    const o = { bagli: { ad: 'Ornek ET-9' }, dilSorulur: true, cihazlar: [{ ...CIHAZ, bagli: true }] };
    expect(yazici(o)).toContain(etiketTr['etiket.yazici.dilBilinmiyor']);
    expect(yazici(o, false)).toContain(etiketTr['etiket.yazici.dilBilinmiyor.yetkisiz']);
  });

  it('iş sürerken boy ve koyuluk düğmeleri kapalı, nedeni yazar', () => {
    const o = { bagli: { ad: 'Ornek ET-9' }, dil: 'tspl' as const, cihazlar: [{ ...CIHAZ, bagli: true }] };
    const boylar = (html: string) => [...html.matchAll(/<button[^>]*aria-pressed[^>]*>/g)].map((m) => / disabled=""/.test(m[0]));
    expect(boylar(yazici(o))).toEqual(Array(7).fill(false));
    const suren = yazici(o, true, { ...IS, asama: 'bekliyor', neden: 'kagit' });
    expect(boylar(suren)).toEqual(Array(7).fill(true));
    expect(suren).toContain(etiketTr['etiket.yazici.isBitince']);
    expect(yazici(o)).not.toContain(etiketTr['etiket.yazici.isBitince']);
  });
});

it('üründe en çok basılacak etikete gelince satırda yazar', () => {
  const satir = (kopya: number) => ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya, eski: null }], bilgi: new Map(), yanit: null, secili: null, rulo: { en: 50, boy: 30 }, fiyatVerir: false });
  expect(satir(100)).toContain('Bir üründen en çok 100 etiket basılır');
  expect(satir(99)).not.toContain('en çok');
});

describe('ekranın sözlüğü', () => {
  const yer = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort();
  it('iki dilde aynı anahtarlar ve yer tutucular; ana sözlükte ikinci kez yok; İngilizcesinde Türkçe harf yok', () => {
    expect(Object.keys(etiketEn)).toEqual(Object.keys(etiketTr));
    for (const [k, v] of Object.entries(etiketTr)) {
      const ing = etiketEn[k as keyof typeof etiketEn];
      expect(yer(ing), k).toEqual(yer(v));
      expect(ing, k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
      expect(Object.hasOwn(tr, k) || Object.hasOwn(en, k), k).toBe(false);
    }
  });

  it('metinlerin andığı düğmeler ekrandaki adıyla yazılı', () => {
    expect(etiketEn['etiket.is.bekle.kagit']).toContain(en['etiket.yazici.hizala']!);
    for (const k of ['etiket.yenileIpucu', 'etiket.gunKapali'] as const) {
      expect(etiketTr[k]).toContain(tr['etiket.yenile']);
      expect(etiketEn[k]).toContain(en['etiket.yenile']!);
    }
  });

  it('açılış betiğine girmez: yalnız ekranın parçaları içe aktarır, ekran gerekince iner', () => {
    const dosyalar = (d: string): string[] => readdirSync(join(kok, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? dosyalar(`${d}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${d}/${e.name}`] : []));
    const alan = (aranan: RegExp) => ['src', 'server', 'shared', 'demo'].flatMap(dosyalar).filter((f) => aranan.test(oku(f)));
    expect(alan(/from '[^']*\/dil\/etiket(?:\.js)?'/)).toEqual(['src/components/etiket/metin.ts']);
    const ekran = (f: string) => f === 'src/pages/EtiketPage.tsx' || f.startsWith('src/components/etiket/');
    expect(alan(/from '(?:[^']*components\/etiket\/|\.\/metin')/).filter((f) => !ekran(f))).toEqual([]);
    expect(alan(/from '[^']*EtiketPage'/)).toEqual([]);
    expect(oku('src/App.tsx')).toContain("lazy(() => import('./pages/EtiketPage'))");
  });
});
