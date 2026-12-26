import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { en, tr } from '@shared/dil';
import { etiketEn, etiketTr } from '@shared/dil/etiket';
import { baskiOlcusu, type Etiket, NOKTA_203, NOKTA_300, RULO_HAZIR } from '@shared/etiket';
import type { AtlananDTO, EtiketAyariDTO, EtiketCihaziDTO, EtiketEkraniDTO, EtiketIsiDTO, EtiketUrunuDTO, EtiketYaziciDurumuDTO, RafUrunuDTO } from '@shared/etiket-ekrani';

/** Etiket bas ekranının kartları ve metinleri: kişinin ne yapacağını söyleyen cümle o kişinin yapabildiği iştir */
const kok = join(__dirname, '..');
const oku = (p: string) => readFileSync(join(kok, p), 'utf8');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const yukle = (p: string): Promise<any> => import(/* @vite-ignore */ join(kok, p));
const { IsKarti } = (await yukle('src/components/etiket/IsKarti.tsx')) as { IsKarti: FC<Record<string, unknown>> };
const { YaziciKarti } = (await yukle('src/components/etiket/YaziciKarti.tsx')) as { YaziciKarti: FC<Record<string, unknown>> };
const { EtiketSatirlari, satirinEtiketleri } = (await yukle('src/components/etiket/EtiketSatirlari.tsx')) as { EtiketSatirlari: FC<Record<string, unknown>>; satirinEtiketleri: (s: object, bilgi: object, yanit: boolean | null) => Etiket[] };
const { EtiketOnizlemesi, EtiketResimleri } = (await yukle('src/components/etiket/EtiketResmi.tsx')) as { EtiketOnizlemesi: FC<Record<string, unknown>>; EtiketResimleri: FC<Record<string, unknown>> };
const { IcerikKarti, EtiketIcerigi } = (await yukle('src/components/etiket/IcerikKarti.tsx')) as { IcerikKarti: FC<Record<string, unknown>>; EtiketIcerigi: FC<Record<string, unknown>> };
const { RafDugmeleri, RafIcerigi } = (await yukle('src/components/etiket/RafListesi.tsx')) as { RafDugmeleri: FC<Record<string, unknown>>; RafIcerigi: FC<Record<string, unknown>> };
const { useDil } = (await yukle('src/lib/dil.ts')) as { useDil: { setState: (s: { dil: string }) => void } };

const ciz = (C: FC<Record<string, unknown>>, p: Record<string, unknown>, client = new QueryClient()) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(C, p)))
    .replaceAll('&#x27;', "'")
    .replaceAll('&amp;', '&');
afterEach(() => useDil.setState({ dil: 'tr' }));

const IS: EtiketIsiDTO = { id: 'i', at: Date.UTC(2026, 11, 24, 9, 5), asama: 'bitti', neden: null, gonderilen: 6, toplam: 6, sonEtiket: null, iptalEdiliyor: false, atlanan: [], satirlar: [{ productId: 'a', kopya: 5, eski: false }], kalan: [], yazicida: 0, yinelenen: 0, silinen: [], bilinmeyen: [] };
const CIHAZ: EtiketCihaziDTO = { yol: 'u', ad: 'Ornek ET-9', sinif: 'bilinmiyor', neden: null, engel: null, bagli: false, baskaProgram: false };
const YAZICI: EtiketYaziciDurumuDTO = { kopru: 'hazir', sanal: false, bagli: null, kopuk: null, dil: null, dpi: null, dilSorulur: false, yarim: false, deneme: null, cihazlar: [CIHAZ], fisPenceresi: false, fisYazicisiYok: false };
const BAGLI: EtiketYaziciDurumuDTO = { ...YAZICI, bagli: { ad: 'Ornek ET-9' }, dil: 'tspl', dpi: 203, cihazlar: [{ ...CIHAZ, bagli: true }] };
const is = (o: Partial<EtiketIsiDTO> = {}, ayarlar = true, y: Partial<EtiketYaziciDurumuDTO> = {}) => ciz(IsKarti, { is: { ...IS, ...o }, yazici: { ...BAGLI, ...y }, ayarlar });
/** Adı `ad` olan düğme kapalı mı */
const dugmeKapali = (html: string, ad: string) => {
  const d = [...html.matchAll(/<button[^>]*>[\s\S]*?<\/button>/g)].find((m) => m[0].includes(ad));
  expect(d, ad).toBeTruthy();
  return / disabled=""/.test(d![0]);
};
const atlanan = (o: Partial<AtlananDTO>): AtlananDTO => ({ productId: 'a', ad: 'Yastık', neden: 'degisti', gonderilen: 0, belirsiz: 0, ...o });

describe('baskı işinin kartı', () => {
  it('durdurulan stok işi, stok yetkisi olmayana: kalan ürünlerin adı ve kimin ekleyeceği yazar, sayı yazmaz', () => {
    const html = is({ asama: 'iptal', sayiGizli: true, toplam: 1, gonderilen: 1, satirlar: [], gizliKalan: ['Yastık', 'Havlu'] }).replace(/<[^>]+>/g, ' ');
    expect(html).toMatch(/Basılacak etiketi kalan ürünler\s+Yastık\s+Havlu\s+Yeni baskıdan önce stok yetkisi olan biri kalanları listeye eklesin/);
    expect(html).not.toMatch(/\d+ etiket/);
  });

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
    expect(cikan).toContain('Yastık: eski fiyatla 5 etiket gönderildi, onları atın');
    expect(cikan).not.toContain(etiketTr['etiket.is.degisen']);
    expect(cikan).toContain(etiketTr['etiket.is.degisenEkle']);
    expect(is({ atlanan: [atlanan({})] })).toContain(etiketTr['etiket.is.degisen']);
    expect(is({ atlanan: [atlanan({ neden: 'yok' })] })).not.toContain(etiketTr['etiket.is.degisenEkle']);
  });

  it('satıştan kalkan ürünün çıkan etiketleri için "yeniden basın" denmez', () => {
    for (const neden of ['yok', 'sifir'] as const) {
      const html = is({ atlanan: [atlanan({ neden, gonderilen: 5 })] });
      expect(html).toContain(etiketTr['etiket.is.kalkan']);
      expect(html).toContain('Yastık: 5 etiket');
      expect(html).not.toContain(etiketTr['etiket.is.eskiKalan']);
    }
  });

  it('durdurulan işte önce kalan etiketler listeye eklenir, sonra bütünü', () => {
    const o = { asama: 'iptal', atlanan: [atlanan({ gonderilen: 5 })], kalan: [{ productId: 'a', kopya: 10, eski: false }, { productId: 'b', kopya: 20, eski: true }] } as const;
    const html = is(o as unknown as Partial<EtiketIsiDTO>);
    expect(html.indexOf('Kalan 30 etiketi listeye ekle')).toBeGreaterThan(-1);
    expect(html.indexOf('Kalan 30 etiketi listeye ekle')).toBeLessThan(html.indexOf(etiketTr['etiket.is.tekrar']));
    // Değişenler kalanların içinde
    expect(html).not.toContain(etiketTr['etiket.is.degisenEkle']);
    expect(is({ asama: 'iptal' })).not.toContain('Kalan');
  });

  it('yarıda kalan iş yazıcı hazır değilken sürdürülemez, nedeni kartta yazar', () => {
    const o = { asama: 'yarida', sonEtiket: { ad: 'Yastık', kopya: 5 } } as const;
    const devam = etiketTr['etiket.is.devam'];
    expect(dugmeKapali(is(o), devam)).toBe(false);
    const kopuk = is(o, true, { bagli: null, dil: null, kopuk: 'Ornek ET-9', cihazlar: [] });
    expect(dugmeKapali(kopuk, devam)).toBe(true);
    expect(kopuk).toContain('Ornek ET-9 takılı değil. USB kablosunu');
    // Bırakmak her zaman açık
    expect(dugmeKapali(kopuk, etiketTr['etiket.is.birak'])).toBe(false);
    const hal = (y: Partial<EtiketYaziciDurumuDTO>, metin: string, ayarlar = true) => {
      const html = is(o, ayarlar, y);
      expect(dugmeKapali(html, devam), metin).toBe(true);
      expect(html).toContain(metin);
    };
    hal({ bagli: null, dil: null, kopru: 'baslatiliyor', kopuk: 'Ornek ET-9' }, etiketTr['etiket.yazici.araniyor']);
    hal({ bagli: null, dil: null }, etiketTr['etiket.once.yazici']);
    hal({ dil: null }, etiketTr['etiket.yazici.dilBilinmiyor.yetkisiz'], false);
    hal({ dil: 'zpl', dpi: null }, tr['hata.etiket_cozunurluk_bilinmiyor']);
    hal({ dil: 'zpl', dpi: null }, etiketTr['etiket.yazici.dilBilinmiyor.yetkisiz'], false);
    hal({ deneme: { asama: 'bekliyor', neden: 'kapak' } }, etiketTr['etiket.is.bekle.kapak']);
    expect(dugmeKapali(is(o, true, { yarim: true }), devam)).toBe(true);
  });
});

describe('Zebra’nın bekledikleri', () => {
  const ZEBRA = { dil: 'zpl', dpi: 203 } as const;
  it('etiketi alma, soğuma ve hizalama söylenir; hizalama yetkisi olmayana düğme söylenmez', () => {
    const bekleyen = (neden: EtiketIsiDTO['neden'], ayarlar = true) => is({ asama: 'bekliyor', neden }, ayarlar, ZEBRA);
    expect(bekleyen('alinmadi')).toContain('Çıkan etiketi alın, baskı sürer');
    expect(bekleyen('sicak')).toContain('Yazıcı ısındı. Soğuyunca kendiliğinden sürer');
    // İş sürerken hizalama düğmesi kapalıdır: önce durdurulur. Kapanan işte doğrudan hizalanır
    expect(bekleyen('hizala')).toContain('Yazıcı etiketlerin arasını bulamıyor. Baskıyı durdurun, sonra Etiketi hizala’ya basın');
    expect(is({ asama: 'bitti', neden: 'hizala', yazicida: 3 }, true, ZEBRA)).toContain('Yazıcı etiketlerin arasını bulamıyor. Etiketi hizala’ya basın');
    expect(bekleyen('hizala', false)).not.toContain(tr['etiket.yazici.hizala']);
  });

  it('kapanan işin yazıcıda kalanları: beklediği ve durdurulan işte çıkacakları yazar', () => {
    const html = is({ asama: 'bitti', neden: 'kagit', yazicida: 3 }, true, ZEBRA);
    expect(html).toContain(etiketTr['etiket.is.bekle.kagit.kapali']);
    expect(html).toContain(etiketTr['etiket.is.yazicida']);
    expect(is({ asama: 'iptal', yazicida: 3 })).toContain(etiketTr['etiket.is.yazicida']);
    // Sorunsuz biten işte ve işler yürürken yazmaz
    for (const o of [{ asama: 'bitti', yazicida: 3 }, { asama: 'iptal' }, { asama: 'suruyor', yazicida: 3 }] as const) expect(is(o)).not.toContain(etiketTr['etiket.is.yazicida']);
  });

  it('fiyat değişince silinenler, iki kez çıkabilenler ve çıktığı bilinmeyenler ayrı ayrı, sayısıyla', () => {
    const html = is({
      atlanan: [atlanan({ gonderilen: 5, belirsiz: 3 }), atlanan({ ad: 'Bardak', neden: 'yok', belirsiz: 2 })],
      yinelenen: 4,
      silinen: [{ productId: 'b', ad: 'Havlu', kopya: 2, eski: false, degisti: false }, { productId: 'c', ad: 'Minder', kopya: 1, eski: false, degisti: true }],
      bilinmeyen: [{ ad: 'Perde', kopya: 6 }],
      kalan: [{ productId: 'b', kopya: 2, eski: false }],
    });
    expect(html).toContain('Yastık: eski fiyatla en çok 8 etiket çıktı, çıkanları atın');
    expect(html).toContain('Bardak: en çok 2 etiket');
    expect(html).toContain(etiketTr['etiket.is.silinen']);
    expect(html).toContain('Havlu: 2 etiket<');
    expect(html).toContain('Minder: 1 etiket. Eski fiyatla çıkan olduysa atın');
    expect(html).toContain('en çok 4 etiket iki kez çıkmış olabilir');
    expect(html).toContain(etiketTr['etiket.is.bilinmeyen']);
    expect(html).toContain('Perde: 6 etiket');
    expect(html).toContain('Kalan 2 etiketi listeye ekle');
    for (const k of ['silinen', 'bilinmeyen', 'degisen'] as const) expect(is()).not.toContain(etiketTr[`etiket.is.${k}`]);
  });
});

const yazici = (o: Partial<EtiketYaziciDurumuDTO>, ayarlar = true, isi: EtiketIsiDTO | null = null, ayar: Partial<EtiketAyariDTO> = {}) => {
  const ekran: EtiketEkraniDTO = { yazici: { ...YAZICI, ...o }, ayar: { rulo: '50x30', sag: 0, asagi: 0, ters: false, koyuluk: 'normal', enCok: null, nokta: NOKTA_203, surum: 1, ...ayar }, is: isi, urunlerAlindi: null, gunAcik: true };
  return ciz(YaziciKarti, { ekran, ayarlar, etiket: null });
};

describe('yazıcı kartı', () => {
  it('kendi kaydırmasını yok sayma anahtarı yalnız ZPL konuşan yazıcıda', () => {
    const ad = etiketTr['etiket.yazici.ustSifir'];
    expect(yazici({ ...BAGLI, dil: 'zpl' })).toContain(ad);
    expect(yazici(BAGLI)).not.toContain(ad);
    expect(yazici({ ...BAGLI, dil: 'zpl' }, false)).not.toContain(ad);
  });

  it('seçilebilecek yazıcı takılıyken kablo değil seçim söylenir; yetkisi olmayana yalnız kimin bağlayacağı', () => {
    expect(yazici({})).toContain(etiketTr['etiket.yazici.secin']);
    expect(yazici({})).not.toContain(etiketTr['etiket.yazici.yok']);
    expect(yazici({}, false)).toContain(etiketTr['etiket.yazici.ayarYetkisi']);
    expect(yazici({}, false)).not.toMatch(/kablosunu|listeden/);
    expect(yazici({}, false)).not.toMatch(/<button/);
    for (const a of [true, false]) expect(yazici({ cihazlar: [] }, a)).toContain(etiketTr['etiket.yazici.yok']);
  });

  it('takılı yazıcı etiket basamıyorsa nedeni kasiyere de yazar, düğmesiz', () => {
    const desteksiz = { ...CIHAZ, ad: 'Ornek 300', sinif: 'desteklenmiyor' as const, neden: 'cozunurluk' as const };
    const fis = { ...CIHAZ, ad: 'Ornek Fis', sinif: 'fis' as const };
    for (const a of [true, false]) {
      const html = yazici({ cihazlar: [desteksiz, fis] }, a);
      expect(html).toContain(etiketTr['etiket.yazici.kullanilamaz']);
      expect(html).toContain('Ornek 300');
      expect(html).toContain(etiketTr['etiket.yazici.cozunurluk']);
      expect(html).not.toContain(etiketTr['etiket.yazici.yok']);
      // Yalnız fiş yazıcısı takılı: etiket yazıcısının kablosu yine bakılacak yerdir
      const yalniz = yazici({ cihazlar: [fis] }, a);
      expect(yalniz).toContain(etiketTr['etiket.yazici.yalnizFis']);
      expect(yalniz).toContain('Ornek Fis');
      expect(yalniz).not.toContain(etiketTr['etiket.yazici.ayarYetkisi']);
    }
    // Ayarı değiştiremeyene ayarın yeri söylenmez
    const secili = { cihazlar: [{ ...fis, engel: 'fis_secili' as const }] };
    expect(yazici(secili)).toContain(etiketTr['etiket.yazici.fisSecili']);
    expect(yazici(secili, false)).not.toContain(etiketTr['etiket.yazici.fisSecili']);
    // Bağlı yazıcısı olan kasiyere öteki yazıcılar gösterilmez
    expect(yazici({ ...BAGLI, cihazlar: [...BAGLI.cihazlar, fis] }, false)).not.toContain('Ornek Fis');
  });

  it('bekleyen deneme etiketi yazıcının nedenini söyler', () => {
    const bekleyen = (neden: 'kagit' | 'kapak' | 'yanit', ayarlar = true) => yazici({ ...BAGLI, deneme: { asama: 'bekliyor', neden } }, ayarlar);
    expect(bekleyen('kagit')).toContain(etiketTr['etiket.yazici.bekle.kagit']);
    expect(bekleyen('kagit')).toContain(tr['etiket.yazici.hizala']);
    expect(bekleyen('kagit', false)).toContain(etiketTr['etiket.yazici.bekle.kagit.yetkisiz']);
    expect(bekleyen('kapak')).toContain(etiketTr['etiket.is.bekle.kapak']);
    expect(bekleyen('yanit')).toContain(etiketTr['etiket.is.bekle.yanit']);
    expect(yazici({ ...BAGLI, deneme: { asama: 'suruyor', neden: null } })).toContain(etiketTr['etiket.yazici.basiyor']);
  });

  it('dili bilinmeyen yazıcıda deneme etiketi yalnız basabilene söylenir', () => {
    const o = { bagli: { ad: 'Ornek ET-9' }, dilSorulur: true, cihazlar: [{ ...CIHAZ, bagli: true }] };
    expect(yazici(o)).toContain(etiketTr['etiket.yazici.dilBilinmiyor']);
    expect(yazici(o, false)).toContain(etiketTr['etiket.yazici.dilBilinmiyor.yetkisiz']);
  });

  it('çözünürlüğü bilinmeyen ZPL yazıcısında önce deneme etiketi istenir; bilinince kartta yazar, TSPL yazıcısında yazmaz', () => {
    const o = { ...BAGLI, dil: 'zpl' as const };
    expect(yazici({ ...o, dpi: null })).toContain(tr['hata.etiket_cozunurluk_bilinmiyor']);
    expect(yazici({ ...o, dpi: null }, false)).toContain(etiketTr['etiket.yazici.dilBilinmiyor.yetkisiz']);
    for (const dpi of [203, 300] as const) {
      expect(yazici({ ...o, dpi })).toContain(`Çözünürlük: ${dpi} dpi`);
      expect(yazici({ ...o, dpi })).not.toContain(tr['hata.etiket_cozunurluk_bilinmiyor']);
    }
    expect(yazici(BAGLI)).not.toContain('Çözünürlük');
  });

  it('kafası rulodan dar yazıcıda etiketin dar çizildiği yazar, kasiyere de; rulo kafadan genişse yalnız', () => {
    const dar = (rulo: EtiketAyariDTO['rulo'], enCok: number | null, ayarlar = true) => yazici(BAGLI, ayarlar, null, { rulo, enCok }).includes('en çok 56 mm genişliğe basar');
    expect([dar('60x40', 56), dar('58x40', 56), dar('60x40', 56, false), dar('50x30', 56), dar('60x40', null)]).toEqual([true, true, true, false, false]);
  });

  it('başka programın tuttuğu Zebra: Windows yazıcısının kaldırılacağı yazar', () => {
    const cihazlar = [{ ...CIHAZ, bagli: true, baskaProgram: true }];
    for (const a of [true, false]) expect(yazici({ ...BAGLI, cihazlar }, a)).toContain(tr['hata.etiket_baska_program']);
    expect(yazici(BAGLI)).not.toContain('ZDesigner');
  });

  it('iş sürerken boy ve koyuluk düğmeleri kapalı, nedeni yazar', () => {
    const o = { bagli: { ad: 'Ornek ET-9' }, dil: 'tspl' as const, dpi: 203 as const, cihazlar: [{ ...CIHAZ, bagli: true }] };
    const boylar = (html: string) => [...html.matchAll(/<button[^>]*aria-pressed[^>]*>/g)].map((m) => / disabled=""/.test(m[0]));
    expect(boylar(yazici(o))).toEqual(Array(8).fill(false));
    const suren = yazici(o, true, { ...IS, asama: 'bekliyor', neden: 'kagit' });
    expect(boylar(suren)).toEqual(Array(8).fill(true));
    expect(suren).toContain(etiketTr['etiket.yazici.isBitince']);
    expect(yazici(o)).not.toContain(etiketTr['etiket.yazici.isBitince']);
  });
});

describe('etiketin kendi boyu', () => {
  const secili = (html: string) => [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>([^<]*)</g)].map((m) => m[1]);
  const alanlar = (html: string) => [...html.matchAll(/<input[^>]*inputMode="numeric"[^>]*>/gi)].map((m) => [/ value="([^"]*)"/.exec(m[0])?.[1], / disabled=""/.test(m[0])]);

  it('kendi boyu seçiliyse "Başka boy" basılı görünür, alanlarda o yazar; hazır boyda alan yoktur', () => {
    const kendi = yazici(BAGLI, true, null, { rulo: '70x50' });
    expect(secili(kendi)).toEqual(['Başka boy', 'Normal']);
    expect(alanlar(kendi)).toEqual([['70', false], ['50', false]]);
    for (const soz of ['Genişlik (mm)', 'Yükseklik (mm)', 'Kaydet']) expect(kendi).toContain(soz);
    // Kutularda yazan, yazıcının kullandığı boydur: "kaydedilmedi" satırı yok
    expect(kendi).not.toContain('basana kadar');
    const hazir = yazici(BAGLI, true, null, { rulo: '58x40' });
    expect(secili(hazir)).toEqual(['58 x 40', 'Normal']);
    expect(alanlar(hazir)).toEqual([]);
  });

  it('iş sürerken alanlar ve Kaydet kapalı; kasiyer yalnız boyu görür', () => {
    const suren = yazici(BAGLI, true, { ...IS, asama: 'suruyor' }, { rulo: '70x50' });
    expect(alanlar(suren)).toEqual([['70', true], ['50', true]]);
    expect(dugmeKapali(suren, 'Kaydet')).toBe(true);
    const kasiyer = yazici(BAGLI, false, null, { rulo: '70x50' });
    expect(kasiyer).toContain('70 x 50 mm');
    expect(alanlar(kasiyer)).toEqual([]);
  });

  it('yazıcının kafasından geniş kendi boyunda etiketin dar çizildiği yazar', () => {
    expect(yazici(BAGLI, true, null, { rulo: '70x50', enCok: 56 })).toContain('en çok 56 mm genişliğe basar');
    expect(yazici(BAGLI, true, null, { rulo: '45x30', enCok: 56 })).not.toContain('genişliğe basar');
  });

  it('önizleme o boyda çizilir; boyu eninden uzun etiket ekrana sığar', () => {
    const e: Etiket = { ad: 'Yastık', nitelik: '', fiyat: 1000, eskiFiyat: null, birim: '', barkod: null, sku: 'K-1', para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } };
    const kart = (rulo: EtiketAyariDTO['rulo']) => ciz(EtiketOnizlemesi, { etiketler: [e], ayar: { rulo, sag: 0, asagi: 0, ters: false, koyuluk: 'normal', enCok: null, nokta: NOKTA_203, surum: 1 } });
    const tuval = (rulo: EtiketAyariDTO['rulo']) => kart(rulo).match(/<canvas[^>]*>/)![0];
    expect(kart('70x50')).toContain('70 x 50 mm');
    expect(tuval('70x50')).toMatch(/ width="560" height="400"/);
    expect(tuval('70x50')).not.toContain('style=');
    expect(tuval('30x100')).toContain('style="max-width:7.8rem"');
  });
});

it('üründe en çok basılacak etikete gelince satırda yazar', () => {
  const satir = (kopya: number) => ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya, eski: null }], bilgi: new Map(), yanit: null, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 }, fiyatVerir: false });
  expect(satir(100)).toContain('Bir üründen en çok 100 etiket basılır');
  expect(satir(99)).not.toContain('en çok');
});

it('önizlemenin uyarıları satırda da yazar', () => {
  const para = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
  const ad = 'Nakışlı Çift Kişilik Pamuk Saten Nevresim Takımı Özel Koleksiyon '.repeat(4).trim();
  const urun = { productId: 'a', ad, nitelik: '', barkod: null, sku: 'K-1', fiyat: 1000, eski: null, birim: '', gizli: false, extSource: 'x', extId: null, siteMenuId: null };
  const satir = (a: string) => ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya: 1, eski: null }], bilgi: new Map([['a', { productId: 'a', urun: { ...urun, ad: a }, etiket: { ad: a, nitelik: '', fiyat: 1000, eskiFiyat: null, birim: '', barkod: null, sku: 'K-1', para } }]]), yanit: null, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 }, fiyatVerir: false });
  expect(satir(ad)).toContain(etiketTr['etiket.onizleme.kisaldi']);
  expect(satir('Yastık')).not.toContain(etiketTr['etiket.onizleme.kisaldi']);
});

describe('ürün etiketi ve indirim etiketi', () => {
  const para = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
  const AYAR: EtiketAyariDTO = { rulo: '50x30', sag: 0, asagi: 0, ters: false, koyuluk: 'normal', enCok: null, nokta: NOKTA_203, surum: 1 };
  const bilgi = (productId: string, eski: number | null, o: Partial<Etiket> = {}) => {
    const urun: EtiketUrunuDTO = { productId, ad: `Örnek ${productId}`, nitelik: '', barkod: null, sku: 'K-1', fiyat: 70_000, eski: eski ? { kaynak: 'panel', tutar: eski } : null, birim: '', gizli: false, extSource: null, extId: null, siteMenuId: null };
    return { productId, urun, etiket: { ad: urun.ad, nitelik: '', fiyat: 70_000, eskiFiyat: eski, birim: '', barkod: null, sku: 'K-1', para, ...o } };
  };
  const satir = (productId: string, eski: boolean | null = null) => ({ productId, kopya: 1, eski });
  const turler = (s: object, b: object, yanit: boolean | null) => satirinEtiketleri(s, b, yanit).map((e) => e.eskiFiyat);

  it('soru açıkken indirimdeki ürünün iki etiketi de önizlenir, yanıttan sonra yalnız basılacak olan; indirimsizde hep ürün etiketi', () => {
    const [a, c] = [bilgi('a', 100_000), bilgi('c', null)];
    expect(turler(satir('a'), a, null)).toEqual([100_000, null]);
    expect([turler(satir('a'), a, true), turler(satir('a'), a, false)]).toEqual([[100_000], [null]]);
    expect([turler(satir('a', false), a, true), turler(satir('a', true), a, false)]).toEqual([[null], [100_000]]);
    for (const yanit of [null, true, false]) expect(turler(satir('c'), c, yanit)).toEqual([null]);
    // Eski fiyatı son etiketinden gelen ürün soruya girmez
    const s = { ...a, urun: { ...a.urun, eski: { kaynak: 'son' as const, tutar: 100_000 } } };
    for (const yanit of [null, true, false]) expect([turler(satir('s'), s, yanit), turler(satir('s', true), s, yanit)]).toEqual([[null], [100_000]]);
    expect(turler(satir('x'), { productId: 'x', urun: null, etiket: null }, null)).toEqual([]);
  });

  it('önizlemenin başlığı etiketin adı; soru açıkken iki resim kendi adıyla', () => {
    const kart = (yanit: boolean | null, eski: number | null = 100_000) => ciz(EtiketOnizlemesi, { etiketler: satirinEtiketleri(satir('a'), bilgi('a', eski), yanit), ayar: AYAR });
    const resimler = (html: string) => [...html.matchAll(/<canvas[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(kart(true)).toContain('Önizleme: İndirim etiketi');
    expect(kart(false)).toContain('Önizleme: Ürün etiketi');
    expect(kart(null, null)).toContain('Önizleme: Ürün etiketi');
    expect(resimler(kart(true))).toEqual(['Örnek a: İndirim etiketi']);
    const iki = kart(null);
    expect(iki).not.toContain('Önizleme:');
    expect([...iki.matchAll(/<figcaption[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(['İndirim etiketi', 'Ürün etiketi']);
    expect(resimler(iki)).toEqual(['Örnek a: İndirim etiketi', 'Örnek a: Ürün etiketi']);
    // Dar ekranda kart başlığı yok: tek resim de adını taşır
    expect(ciz(EtiketResimleri, { etiketler: satirinEtiketleri(satir('a'), bilgi('a', 100_000), true), ayar: AYAR })).toMatch(/<figcaption[^>]*>İndirim etiketi</);
  });

  it('sığmayan parçalar adıyla yazar', () => {
    const e = { ...bilgi('a', 987_654_300, { nitelik: 'Beyaz · 200x220', fiyat: 123_456_700, barkod: '4006381333931' }).etiket, ad: 'Pamuklu Nevresim Takımı' };
    const kart = (en: number, boy: number) => {
      const eskisi = { ...RULO_HAZIR['50x30'] };
      Object.assign(RULO_HAZIR['50x30'], { en, boy });
      try {
        return ciz(EtiketOnizlemesi, { etiketler: [e], ayar: AYAR });
      } finally {
        Object.assign(RULO_HAZIR['50x30'], eskisi);
      }
    };
    expect(kart(27, 30)).toContain('Bu boya sığmadı: indirim yüzdesi');
    expect(kart(50, 22)).toContain('Bu boya sığmadı: renk ve ebat');
    expect(kart(60, 40)).not.toContain('Bu boya sığmadı');
  });

  it('satırda seçim: yanıttan sonra, iki indirimli ürün varken ya da satır yanıttan ayrıldıysa; ürünün adı öbeğin adında', () => {
    const liste = (satirlar: object[], yanit: boolean | null) =>
      [...ciz(EtiketSatirlari, { satirlar, bilgi: new Map([['a', bilgi('a', 100_000)], ['b', bilgi('b', 90_000)], ['c', bilgi('c', null)]]), yanit, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 } }).matchAll(/role="group" aria-label="([^"]*)"[^>]*>(.*?)<\/div>/g)].map((m) => [m[1], [...m[2]!.matchAll(/aria-pressed="(\w+)"[^>]*>([^<]*)/g)].map((d) => `${d[2]} ${d[1]}`)]);
    expect(liste([satir('a'), satir('b'), satir('c')], null)).toEqual([]);
    expect(liste([satir('a'), satir('b', false), satir('c')], true)).toEqual([
      ['Örnek a: hangi etiket', ['İndirim etiketi true', 'Ürün etiketi false']],
      ['Örnek b: hangi etiket', ['İndirim etiketi false', 'Ürün etiketi true']],
    ]);
    expect(liste([satir('a'), satir('c')], true)).toEqual([]);
    expect(liste([satir('a', false), satir('c')], true)).toHaveLength(1);
    expect(liste([satir('a', true), satir('c')], true)).toEqual([]);
  });
});

describe('raftaki etiketler', () => {
  const RAF: RafUrunuDTO = { productId: 'a', ad: 'Yastık', nitelik: 'Beyaz', fiyat: 90_000, eski: null, birim: '', barkod: '2000000000015', sku: null, gizli: false, extSource: null, extId: null, siteMenuId: null, raftaki: { fiyat: 80_000, eski: 100_000 }, kopya: 3, alttaki: false };
  const duz = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const icerik = (ad: string, u: Partial<RafUrunuDTO>[] = [{}], o: Record<string, unknown> = {}) => {
    const satirlar = u.map((x, i) => ({ ...RAF, productId: `u${i}`, ...x }));
    return ciz(RafIcerigi, { ad, satirlar, toplam: satirlar.length, secili: new Set(satirlar.map((s) => s.productId)), onSecim: () => {}, ...o });
  };

  it('"Fiyatı değişenler" her zaman var; öbür ikisi yalnız ürünü varken, sayısıyla', () => {
    const ad = (sayilar: object | undefined) => [...ciz(RafDugmeleri, { sayilar, onAc: () => {} }).matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => duz(m[1]!).trim());
    expect(ad(undefined)).toEqual(['Fiyatı değişenler']);
    expect(ad({ degisen: 0, rafta: 0, biten: 0 })).toEqual(['Fiyatı değişenler']);
    expect(ad({ degisen: 4, rafta: 2, biten: 1 })).toEqual(['Fiyatı değişenler 4', 'İndirim etiketi rafta 2', 'İndirimi bitenler 1']);
    useDil.setState({ dil: 'en' });
    expect(ad({ degisen: 4, rafta: 2, biten: 1 })).toEqual(['Prices changed 4', 'Discount labels out 2', 'Sale ended 1']);
  });

  it('satırda raftaki ve kasadaki fiyat, etiket sayısı yazar; hepsi işaretli gelir', () => {
    const html = icerik('degisen');
    expect(duz(html)).toContain('Yastık');
    expect(duz(html)).toMatch(/Rafta ₺800,00, eski fiyat ₺1\.000,00 Kasada ₺900,00 3 etiket/);
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(2);
    // Üstü çizili fiyatı değişen, satış fiyatı aynı kalan ürün: farkın nerede olduğu görünür
    expect(duz(icerik('degisen', [{ fiyat: 80_000, eski: { kaynak: 'panel', tutar: 120_000 } }]))).toMatch(/eski fiyat ₺1\.000,00 Kasada ₺800,00, eski fiyat ₺1\.200,00/);
  });

  it('sayısı gizli ürün: sayı alanı boş, öneri yok, işaretsiz; saymasını söyler, yazılan sayı alanda durur', () => {
    const cizim = (secili: string[], kopya = 0) => icerik('degisen', [{ kopya, sayiGizli: true }, {}], { secili: new Set(secili) });
    const html = cizim(['u1']);
    expect(duz(html)).toContain('Rafta birden çok etiket olabilir. Etiketleri sayın, sayısını yazın');
    expect(html).toMatch(/<input[^>]*aria-label="Yastık: raftaki etiket sayısı"[^>]*value=""|<input[^>]*value=""[^>]*aria-label="Yastık: raftaki etiket sayısı"/);
    expect(duz(html)).not.toMatch(/\b[01] etiket/);
    expect(html.match(/aria-label="[^"]*raftaki etiket sayısı"/g)).toHaveLength(1);
    // "Hepsini seç" işaretli: sayılmayan ürün ona girmez
    expect(html.match(/type="checkbox"[^>]*checked=""/g)).toHaveLength(2);
    expect(cizim(['u0', 'u1'], 6)).toMatch(/value="6"/);
    useDil.setState({ dil: 'en' });
    expect(duz(cizim([]))).toContain('There may be more than one label on the shelf. Count them and type the number');
  });

  it('basılacaklar listesinde sayısı gizli ürün: boş alan ve nedeni, artır ve azalt yok; sayı yazılınca neden kalkar', () => {
    const satir = (o: object) => ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya: 4, eski: null, ...o }], bilgi: new Map([['a', { productId: 'a', urun: { ...RAF, sayiGizli: true }, etiket: null }]]), yanit: null, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 }, onSec: () => {} });
    expect(satir({})).toMatch(/value=""/);
    expect(satir({})).not.toMatch(/value="4"|artır|azalt/);
    expect(duz(satir({}))).toContain('Rafta birden çok etiket olabilir');
    expect(satir({ sayildi: true })).toMatch(/value="4"/);
    expect(duz(satir({ sayildi: true }))).not.toContain('Rafta birden çok etiket olabilir');
  });

  it('indirimi biten üründe altında doğru etiket olmayan ayrıca söylenir, öbür listelerde söylenmez', () => {
    const not = 'Altında doğru fiyatlı ürün etiketi yok';
    expect(duz(icerik('biten'))).toContain(not);
    expect(duz(icerik('biten', [{ alttaki: true }]))).not.toContain(not);
    expect(duz(icerik('degisen'))).not.toContain(not);
    expect(duz(icerik('rafta'))).not.toContain(not);
  });

  it('uzun liste parça parça çizilir, sayı bütün listenindir', () => {
    const html = icerik('degisen', Array.from({ length: 150 }, () => ({})));
    expect(html.match(/data-raf-urun=/g)).toHaveLength(100);
    expect(duz(html)).toContain('150 / 150 ürün seçili');
    expect(duz(html)).toContain('Daha fazla göster');
  });

  it('boş listede ne olmadığı yazar', () => {
    expect(duz(icerik('degisen', []))).toContain('Fiyatı değişen ürün yok');
    expect(duz(icerik('biten', []))).toContain('İndirimi biten ürün yok');
  });

  it('eski fiyatı son etiketten gelen ürünün indirim etiketi satırından seçilir, seçilince nereden geldiği yazar', () => {
    const satir = (kaynak: 'son' | 'panel', eski: boolean | null = true) => {
      const u = { ...RAF, eski: { kaynak, tutar: 100_000 } };
      return duz(ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya: 1, eski }], bilgi: new Map([['a', { productId: 'a', urun: u, etiket: null }]]), yanit: eski, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203 }, onSec: () => {} }));
    };
    expect(satir('son')).toContain('Eski fiyat son etiketten');
    expect(satir('panel')).not.toContain('Eski fiyat son etiketten');
    // Dokunulmadıysa ürün etiketi; seçim satırda, soru yokken de
    expect(satir('son', null)).not.toContain('Eski fiyat son etiketten');
    expect(satir('son', null)).toMatch(/İndirim etiketi\s+Ürün etiketi/);
    expect(satir('panel', null)).not.toContain('Ürün etiketi');
  });
});

describe('etiketin içeriği kartı', () => {
  const para = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
  const AYAR: EtiketAyariDTO = { rulo: '60x40', sag: 0, asagi: 0, ters: false, koyuluk: 'normal', enCok: null, nokta: NOKTA_203, surum: 1 };
  const ORNEK: Etiket = { ad: 'Örnek Nevresim', nitelik: 'Beyaz · 200x220', fiyat: 1_104_200, eskiFiyat: 1_299_000, birim: '', barkod: '2000000000008', sku: 'ORN-0123', para, tasarruf: ['Save KES 1,948', 'Save 1,948'], magaza: 'Ornek Home' };
  const secili = (eskiFiyat: number | null, o: Partial<Etiket> = {}) => ({ productId: 'a', urun: null, etiket: { ...ORNEK, ad: 'Seçili Havlu', eskiFiyat, ...o } });
  const kart = (p: { ilk?: string; secili?: object; alanlar?: EtiketAyariDTO['alanlar']; rulo?: EtiketAyariDTO['rulo']; is?: Partial<EtiketIsiDTO>; ornek?: boolean }) => {
    const client = new QueryClient();
    if (p.ornek !== false) client.setQueryData(['etiket', 'ornek'], { etiket: ORNEK });
    const ekran = { yazici: BAGLI, ayar: { ...AYAR, rulo: p.rulo ?? '60x40', ...(p.alanlar ? { alanlar: p.alanlar } : {}) }, is: p.is ? { ...IS, ...p.is } : null };
    return ciz(EtiketIcerigi, { ekran, secili: p.secili, ilk: p.ilk ?? 'urun' }, client);
  };
  /** Anahtarların adı ve hali, ekrandaki sırayla */
  const anahtarlar = (html: string) => [...html.matchAll(/role="switch" aria-checked="(\w+)"[^>]*>.*?<span class="block">([^<]*)</g)].map((m) => `${m[2]} ${m[1] === 'true' ? 'açık' : 'kapalı'}`);
  const resim = (html: string) => [...html.matchAll(/<canvas[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]);

  it('kart kapalı gelir, içi çizilmez', () => {
    const html = ciz(IcerikKarti, { ekran: { yazici: BAGLI, ayar: AYAR, is: null }, secili: undefined });
    expect(html).toContain('Etiketin içeriği');
    expect(html).not.toMatch(/<details[^>]* open/);
    expect(html).not.toContain('role="switch"');
  });

  it('her etiketin kendi anahtarları; fiyatın anahtarı yok, her zaman yazanlar söylenir', () => {
    expect(anahtarlar(kart({}))).toEqual(['Renk ve ebat açık', 'Stok kodu kapalı', 'Mağaza adı kapalı']);
    expect(kart({})).toContain('Ad, fiyat ve barkod her zaman yazar');
    const indirim = kart({ ilk: 'indirim', alanlar: { indirim: { barkod: false, tasarruf: true } } });
    expect(anahtarlar(indirim)).toEqual(['Renk ve ebat açık', 'Barkod kapalı', 'Stok kodu kapalı', 'İndirim yüzdesi açık', 'İndirim tutarı açık', 'Mağaza adı kapalı']);
    expect(indirim).toContain('Ad, fiyat ve eski fiyat her zaman yazar');
  });

  it('resim seçili üründen; ürün yoksa ya da indirimde değilse "Örnek" yazan örnekten', () => {
    const ornek = (html: string) => html.includes('>Örnek<');
    const hal = (p: Parameters<typeof kart>[0]) => {
      const html = kart(p);
      return [...resim(html), ornek(html), html.includes('Seçili ürün indirimde değil')];
    };
    expect(hal({})).toEqual(['Örnek Nevresim: Ürün etiketi', true, false]);
    expect(hal({ ilk: 'indirim' })).toEqual(['Örnek Nevresim: İndirim etiketi', true, false]);
    expect(hal({ secili: secili(1_299_000) })).toEqual(['Seçili Havlu: Ürün etiketi', false, false]);
    expect(hal({ secili: secili(1_299_000), ilk: 'indirim' })).toEqual(['Seçili Havlu: İndirim etiketi', false, false]);
    expect(hal({ secili: secili(null) })).toEqual(['Seçili Havlu: Ürün etiketi', false, false]);
    expect(hal({ secili: secili(null), ilk: 'indirim' })).toEqual(['Örnek Nevresim: İndirim etiketi', true, true]);
    // Örnek gelmeden resim yok, yeri ayrılı
    const bekleyen = kart({ ornek: false, rulo: '40x30' });
    expect(resim(bekleyen)).toEqual([]);
    expect(bekleyen).toContain('aspect-ratio:40 / 30');
  });

  it('sığmayan ve üründe olmayan parça adıyla yazar', () => {
    const hepsi = { indirim: { sku: true, tasarruf: true, magaza: true } };
    expect(kart({ ilk: 'indirim', alanlar: hepsi })).not.toContain('Bu boya sığmadı');
    // Tutar eski fiyatın satırında yer arar: dar etikette genişliğe sığmaz, üstteki mağaza adı ondan bağımsızdır
    expect(kart({ ilk: 'indirim', alanlar: hepsi, rulo: '40x30' })).toContain('<li>Bu boya sığmadı: indirim tutarı</li>');
    expect(kart({ ilk: 'indirim', alanlar: hepsi, rulo: '40x30', secili: secili(1_299_000, { magaza: 'Ornek Home '.repeat(6).trim() }) })).toContain('<li>Bu boya sığmadı: mağaza adı, indirim tutarı</li>');
    const eksik = kart({ secili: secili(null, { sku: null, magaza: ' ' }), alanlar: { urun: { sku: true, magaza: true } } });
    expect(eksik).toContain('Bu ürünün stok kodu yok');
    expect(eksik).toContain('İşletme adı boş: Yönetim › Ayarlar ve yedek’te yazın');
    expect(kart({ secili: secili(null, { sku: null, magaza: ' ' }) })).not.toContain('stok kodu yok');
  });

  it('iş sürerken anahtarlar kapalı, nedeni yazar', () => {
    const html = kart({ is: { asama: 'suruyor' } });
    expect([...html.matchAll(/role="switch"[^>]*disabled=""/g)]).toHaveLength(3);
    expect(html).toContain('Yazıcıdaki iş bitince değişir');
    expect(kart({ is: { asama: 'bitti' } })).not.toContain('Yazıcıdaki iş bitince değişir');
  });

  it('barkodu kapatılmış indirim etiketinde barkodun eksiği satırda söylenmez, ürün etiketinde söylenir', () => {
    const e = { ...ORNEK, barkod: null };
    const urun = { productId: 'a', ad: e.ad, nitelik: '', barkod: null, sku: 'K-1', fiyat: e.fiyat, eski: { kaynak: 'panel', tutar: e.eskiFiyat }, birim: '', gizli: false, extSource: null, extId: null, siteMenuId: null };
    const satir = (yanit: boolean | null, alanlar?: object) => ciz(EtiketSatirlari, { satirlar: [{ productId: 'a', kopya: 1, eski: null }], bilgi: new Map([['a', { productId: 'a', urun, etiket: e }]]), yanit, secili: null, olcu: { rulo: RULO_HAZIR['50x30'], enCok: null, nokta: NOKTA_203, ...(alanlar ? { alanlar } : {}) } }).includes('Barkod yok');
    const kapali = { indirim: { barkod: false } };
    expect([satir(true), satir(true, kapali), satir(false, kapali), satir(null, kapali)]).toEqual([true, false, true, true]);
  });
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
    for (const k of ['etiket.is.bekle.kagit', 'etiket.yazici.bekle.kagit'] as const) expect(etiketEn[k]).toContain(en['etiket.yazici.hizala']!);
    for (const k of ['etiket.yenileIpucu', 'etiket.gunKapali'] as const) {
      expect(etiketTr[k]).toContain(tr['etiket.yenile']);
      expect(etiketEn[k]).toContain(en['etiket.yenile']!);
    }
    expect(etiketTr['etiket.raf.duruyorIpucu']).toContain(tr['etiket.raf.duruyor']);
    expect(etiketEn['etiket.raf.duruyorIpucu']).toContain(en['etiket.raf.duruyor']!);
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

it('önizleme yazıcının çözünürlüğünde çizilir', () => {
  const etiket: Etiket = { ad: 'Yastık', nitelik: '', fiyat: 1000, eskiFiyat: null, birim: '', barkod: null, sku: 'K-1', para: { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 } };
  const ayar = { rulo: '50x30', sag: 0, asagi: 0, ters: false, koyuluk: 'normal', enCok: null, surum: 1 } as const;
  const olcu = (nokta: typeof NOKTA_203 | typeof NOKTA_300) => {
    const r = ciz(EtiketResimleri, { etiketler: [etiket], ayar: { ...ayar, nokta } }).match(/<canvas[^>]*>/)![0];
    return ['width', 'height'].map((ad) => Number(r.match(new RegExp(` ${ad}="(\\d+)"`))![1]));
  };
  expect(olcu(NOKTA_203)).toEqual([400, 240]);
  expect(olcu(NOKTA_300)).toEqual([584, 354]);
  expect(baskiOlcusu({ ...ayar, nokta: NOKTA_300 }).nokta).toBe(NOKTA_300);
});
