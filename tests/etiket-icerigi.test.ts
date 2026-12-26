import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { alanAcik, type BaskiOlcusu, baskiOlcusu, type Etiket, ETIKET_ALANLARI, type EtiketAlani, type EtiketAlanlari, etiketTasarrufu, etiketTuru, type EtiketTuru, etiketYuzdesi, farkliAlanlar, NOKTA_203, NOKTA_300, RULO_HAZIR, type RuloBoyu } from '@shared/etiket';
import { barkodSorunu, type DusenParca, etiketCiz, type EtiketKutusu, etiketYerlesimi } from '@shared/etiket-cizim';
import { paraBicimi, type ParaProfili } from '@shared/money';
import type { Raster } from '@shared/raster';

/**
 * Etiketin içeriği (shared/etiket.ts `ETIKET_ALANLARI`, shared/etiket-cizim.ts): açılıp kapanan parçalar her ölçüde üst üste
 * binmez, sırayla düşer ve adıyla söylenir; ad ve fiyatlar hiçbir ayarla kalkmaz; tutar ve yüzde basılı iki fiyatla tutar.
 * Ayar hiç değişmemişken etiket önceki sürümünkiyle nokta nokta aynıdır
 */

const KES = { paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 };
const TRY = { paraBirimi: 'TRY', yerel: 'tr-TR', kesir: 2 };
const KES2 = { ...KES, kesir: 2 };
const TRY0 = { ...TRY, kesir: 0 };
const BOYLAR = Object.keys(RULO_HAZIR) as RuloBoyu[];
const OLCULER = [NOKTA_203, NOKTA_300].flatMap((nokta) => BOYLAR.map((rulo) => [`${rulo} ${nokta === NOKTA_300 ? 300 : 203}`, rulo, nokta] as const));
const olcu = (rulo: RuloBoyu, nokta: BaskiOlcusu['nokta'], alanlar?: EtiketAlanlari) => baskiOlcusu({ rulo, enCok: null, nokta, alanlar });

/** Sunucunun kurduğu gibi (server/services/etiket.ts `tasarrufYazilari`) */
function tutarYazilari(eski: number | null, yeni: number, para: ParaProfili): string[] {
  const fark = eski === null ? null : etiketTasarrufu(eski, yeni, para.kesir);
  if (fark === null) return [];
  const p = paraBicimi(para);
  return [p.tlShort(fark), p.tlShort(fark).slice(p.simge.length + p.ara.length)].map((x) => (para.yerel === 'tr-TR' ? `${x} indirim` : `Save ${x}`));
}
const etiket = (x: Partial<Etiket> = {}): Etiket => {
  const e = { ad: 'Sample Duvet Cover Set', nitelik: 'White · 200x220', fiyat: 1_104_200, eskiFiyat: 1_299_000 as number | null, birim: '', barkod: '4006381333931' as string | null, sku: 'ORN-0123' as string | null, para: KES, magaza: 'Example Home', ...x };
  return { tasarruf: tutarYazilari(e.eskiFiyat, e.fiyat, e.para), ...e };
};
const ozet = (r: Raster) => createHash('sha256').update(`${r.width}x${r.height}:`).update(r.bits).digest('hex');
const kutu = (e: Etiket, o: BaskiOlcusu, tur: EtiketKutusu['tur']) => etiketYerlesimi(e, o).kutular.find((k) => k.tur === tur);
const yazi = (e: Etiket, o: BaskiOlcusu, tur: EtiketKutusu['tur']) =>
  kutu(e, o, tur)
    ?.yazilar.map((y) => y.metin)
    .join(' ');
/** Fiyat yazısının boyu (em, nokta) */
const em = (e: Etiket, o: BaskiOlcusu) => Math.max(...kutu(e, o, 'fiyat')!.yazilar.map((y) => y.boy));
/** Türün bütün anahtar birleşimleri */
function birlesimler(tur: EtiketTuru): EtiketAlanlari[] {
  const alanlar = Object.keys(ETIKET_ALANLARI[tur]) as EtiketAlani[];
  return Array.from({ length: 2 ** alanlar.length }, (_, n) => ({ [tur]: Object.fromEntries(alanlar.map((a, i) => [a, (n >> i) % 2 === 1])) }));
}

describe('ayar', () => {
  it('varsayılanlar: ürün etiketinde renk ve ebat, indirim etiketinde barkod ve yüzde de; türün olmayan parçası açılmaz', () => {
    expect(ETIKET_ALANLARI).toEqual({ urun: { nitelik: true, sku: false, magaza: false }, indirim: { nitelik: true, barkod: true, sku: false, yuzde: true, tasarruf: false, magaza: false } });
    const hepsi = (tur: EtiketTuru, a?: EtiketAlanlari) => (Object.keys(ETIKET_ALANLARI.indirim) as EtiketAlani[]).filter((x) => alanAcik(a, tur, x));
    expect([hepsi('urun'), hepsi('indirim')]).toEqual([['nitelik', 'barkod'], ['nitelik', 'barkod', 'yuzde']]);
    // Ürün etiketinin barkodu kapanmaz, tutarı ve yüzdesi açılmaz
    const bozuk = { urun: { barkod: false, yuzde: true, tasarruf: true } } as EtiketAlanlari;
    expect(hepsi('urun', bozuk)).toEqual(['nitelik', 'barkod']);
  });

  it('yalnız varsayılandan farklı olanlar saklanır, hep aynı sırayla; bilinmeyen tür, parça ve değer atılır', () => {
    for (const ham of [undefined, null, 5, 'x', [], {}, { urun: null }, { urun: { nitelik: true, sku: false }, indirim: { yuzde: true } }, { urun: { fiyat: false, barkod: false } }, { baska: { sku: true } }, { urun: { sku: 'evet' } }]) expect(farkliAlanlar(ham)).toBeUndefined();
    expect(JSON.stringify(farkliAlanlar({ indirim: { magaza: true, eski: false, barkod: false, nitelik: true }, urun: { sku: true } }))).toBe('{"urun":{"sku":true},"indirim":{"barkod":false,"magaza":true}}');
  });
});

describe('varsayılanda etiket önceki sürümünkiyle aynı', () => {
  // 0.123.0'ın çizimiyle hesaplandı: o sürümün bilmediği tutar, mağaza adı ve barkodun yanındaki kod etikete hiçbir şey eklemez
  const ONCEKI: Record<string, string> = {
    '40x30 203': '622ba66315c321edddcbc0c25a61ada06a2df4edb98db2db47158544a9ea1a5d',
    '50x30 203': '35ac0aff4f7aa3382c7e09e6dca56167d6d2ff5e6e6f3a44fa69fe4f9672b143',
    '58x40 203': '8b45df3123b66bf7fa7620ba4e80853d579276b0d4ade84fca0770ce17e07418',
    '60x40 203': 'aa604db0946d326fcd5907b63ce637cc4f7f47fc7db4c36bc4778a6a7a0ea1f3',
    '40x30 300': 'd0de6c67d692a7675fa779a895e79dbbb75e887ce71637c592c2420ca7b99567',
    '50x30 300': '7e39fc5803667aa4eb43cd30b271ee6f3fabe3282c9063e86adba6878f2b6a79',
    '58x40 300': '8e1cf3af3a6821890f9abea5ef73a45c527f75c406bc51df98229ae02e95892b',
    '60x40 300': 'e6e881d745fd2f610c349c5fddcf746a36e74d0c6030e282f5155cd97f6fa73d',
  };
  const ADLAR = ['Kupa', 'Satin Stripe Duvet Cover Set Queen5', 'Pamuklu Nevresim Takımı Çift Kişilik Çizgili Lacivert', 'Çok Uzun Ürün Adı Ğ '.repeat(8), ''];
  const NITELIKLER = ['', 'Beyaz · 200x220', `${'Kırık Beyaz Çizgili Desenli '.repeat(3)}· 200x220x30 cm`];
  const FIYATLAR = [[KES, 95_000, null], [KES, 1_104_200, 1_299_000], [KES, 123_456_700, 234_567_800], [KES, 100, 987_654_300], [KES, 99_500, 100_000], [TRY, 124_950, 189_990], [TRY, 123_456_789, 234_567_890], [KES, 875_000, 875_000]] as const;
  const KODLAR = [['4006381333931', 'ORN-42'], ['96385074', null], ['ORN-0123', 'ORN-0123'], ['X'.repeat(60), 'A'], ['4006381333932', 'ORN-42'], [null, 'ORN-42'], [null, 'ORNEK-URUN-CIFT-KISILIK-LACIVERT-200X220'], [null, null]] as const;
  const ORNEKLER = ADLAR.flatMap((ad) => NITELIKLER.flatMap((nitelik) => FIYATLAR.flatMap(([para, fiyat, eskiFiyat]) => KODLAR.flatMap(([barkod, sku]) => ['', '/ m'].map((birim) => ({ ad, nitelik, para, fiyat, eskiFiyat, barkod, sku, birim })))))).filter((_, i) => i % 11 === 0);

  it.each(OLCULER)('%s', (ad, rulo, nokta) => {
    const h = createHash('sha256');
    for (const x of ORNEKLER) h.update(ozet(etiketCiz(etiket(x), olcu(rulo, nokta))));
    expect(h.digest('hex')).toBe(ONCEKI[ad]);
    // Varsayılanın kendisi yazılmışsa da aynı etiket
    for (const x of ORNEKLER.slice(0, 12)) expect(ozet(etiketCiz(etiket(x), olcu(rulo, nokta, ETIKET_ALANLARI)))).toBe(ozet(etiketCiz(etiket(x), olcu(rulo, nokta))));
  });
});

describe('yerleşim', () => {
  const ORNEKLER: Partial<Etiket>[] = [
    {},
    { ad: 'Satin Stripe Duvet Cover Set Queen5', barkod: 'ORN-0123', sku: 'gjpq,(y)' },
    { ad: 'Çok Uzun Ürün Adı Ğ '.repeat(6), fiyat: 123_456_700, eskiFiyat: 234_567_800, birim: '/ kg' },
    { ad: 'Kupa', nitelik: `${'Kırık Beyaz Çizgili Desenli '.repeat(4)}· 200x220x30 cm`, para: TRY, fiyat: 124_950, eskiFiyat: 189_990, barkod: null },
    { ad: 'İğne Oyalı Şal', para: TRY, fiyat: 123_456_789, eskiFiyat: 234_567_890, barkod: '4006381333932', sku: 'ORNEK-CIFT-LACIVERT-200X220' },
    { ad: '', nitelik: '', fiyat: 100, eskiFiyat: 987_654_300, barkod: 'X'.repeat(60), magaza: 'Örnek Ev Tekstili ve Züccaciye Sanayi Ticaret Limited Şirketi Ğ' },
    { sku: null, barkod: null, magaza: '' },
  ];

  it.each(OLCULER)('%s: bütün birleşimlerde parçalar içeride ve ayrı; fiyatlar hep var, düşen adıyla söylenir, sırası değişmez', (_ad, rulo, nokta) => {
    const [kenar, ara, haneArasi, adArasi] = nokta === NOKTA_300 ? [12, 9, 8, 3] : [8, 6, 5, 2];
    let sayac = 0;
    for (const x of ORNEKLER)
      for (const e of [etiket(x), etiket({ ...x, eskiFiyat: null })]) {
        const tur = etiketTuru(e);
        const para = paraBicimi(e.para);
        for (const alanlar of birlesimler(tur)) {
          const y = etiketYerlesimi(e, olcu(rulo, nokta, alanlar));
          const hata: string[] = [];
          const var_ = (t: EtiketKutusu['tur']) => y.kutular.some((k) => k.tur === t);
          const acik = (a: EtiketAlani) => alanAcik(alanlar, tur, a);
          for (const k of y.kutular) if (k.x < 0 || k.y < kenar || k.x + k.en > y.en || k.y + k.boy > y.boy - kenar) hata.push(`${k.tur} etiketin dışında`);
          y.kutular.forEach((a, i) => {
            for (const b of y.kutular.slice(i + 1)) {
              const dikey = Math.max(a.y, b.y) - Math.min(a.y + a.boy, b.y + b.boy);
              const yatay = Math.max(a.x, b.x) - Math.min(a.x + a.en, b.x + b.en);
              const turler = [a.tur, b.tur].sort().join();
              const enAz = turler === 'ad,ad' ? adArasi : turler === 'barkod,kod' || turler === 'barkod,sku' ? haneArasi : ara;
              if (dikey < enAz && yatay < ara) hata.push(`${a.tur} ile ${b.tur}: ${dikey}, ${yatay}`);
            }
          });
          const metin = (t: EtiketKutusu['tur']) => y.kutular.find((k) => k.tur === t)?.yazilar.map((m) => m.metin).join('') ?? '';
          const yalin = (s: string) => s.replace(/[\s\u00a0]/g, '');
          if (yalin(metin('fiyat')) !== yalin(`${para.tl(e.fiyat)}${e.birim}`)) hata.push(`fiyat: ${metin('fiyat')}`);
          if (yalin(metin('eski')) !== (tur === 'indirim' ? yalin(para.tl(e.eskiFiyat!)) : '')) hata.push(`eski fiyat: ${metin('eski')}`);

          // Her parça ya basılır ya da ayarı açıkken yer bulamadığı söylenir; kapalı olan ne basılır ne söylenir
          const icerik: Record<DusenParca, boolean> = {
            sku: acik('sku') && acik('barkod') && !!e.sku && !!e.barkod,
            magaza: acik('magaza') && !!e.magaza,
            tasarruf: acik('tasarruf') && !!e.tasarruf?.length,
            rozet: tur === 'indirim' && acik('yuzde') && etiketYuzdesi(e.eskiFiyat!, e.fiyat, 100 / 10 ** e.para.kesir) !== null,
            nitelik: acik('nitelik') && !!e.nitelik,
          };
          for (const [p, beklenen] of Object.entries(icerik) as [DusenParca, boolean][]) if (Number(var_(p)) + Number(y.dusen.includes(p)) !== Number(beklenen)) hata.push(`${p}: basılan ${var_(p)}, düşen ${y.dusen.includes(p)}`);
          // Sıra: mağazanın adı, indirim tutarı, yüzde, renk ve ebat
          if (y.dusen.includes('nitelik') && var_('magaza')) hata.push('mağaza adı renkten sonra düştü');
          if (y.dusen.includes('rozet') && var_('tasarruf')) hata.push('tutar yüzdeden sonra düştü');
          if (JSON.stringify(y.dusen) !== JSON.stringify((['sku', 'magaza', 'tasarruf', 'rozet', 'nitelik'] as const).filter((p) => y.dusen.includes(p)))) hata.push(`düşenlerin sırası: ${y.dusen}`);

          // Kapalı barkodun ne çizgisi ne hanesi ne uyarısı var; barkodu olmayan ürünün kodu ayara bakmadan yazar
          if (!acik('barkod') && (var_('barkod') || y.barkodNedeni !== null)) hata.push('kapalı barkod');
          if (barkodSorunu(e.barkod, olcu(rulo, nokta, alanlar), tur) !== y.barkodNedeni) hata.push('satırdaki barkod uyarısı başka');
          if (!e.barkod && metin('kod') === '' && e.sku) hata.push('barkodsuz ürünün kodu yok');
          if (!acik('barkod') && e.barkod && !acik('sku') && var_('kod')) hata.push('kapalı barkodun hanesi');
          expect(hata, JSON.stringify({ alanlar, ad: e.ad.slice(0, 12), barkod: e.barkod, fiyat: e.fiyat })).toEqual([]);
          sayac++;
        }
      }
    expect(sayac).toBe(ORNEKLER.length * (2 ** 6 + 2 ** 3));
  });

  it.each(OLCULER)('%s: tutar satış fiyatını küçültmez; mağazanın adı adı kısaltmaz, fiyatı eşiğin altına indirmez, renk ve ebadı düşürmez', (_ad, rulo, nokta) => {
    for (const x of [...ORNEKLER, { ad: 'Embroidered Cotton Duvet Cover Set King' }, { ad: 'Quilted Jungle 2li İpek Çarşaf Örgü' }])
      for (const eskiFiyat of [etiket(x).eskiFiyat, null]) {
        const e = etiket({ ...x, eskiFiyat });
        const tur = etiketTuru(e);
        const [duz, tutarli, adli] = [undefined, { indirim: { tasarruf: true } }, { [tur]: { magaza: true } }].map((a) => olcu(rulo, nokta, a));
        expect(em(e, tutarli!)).toBe(em(e, duz!));
        const [once, sonra] = [etiketYerlesimi(e, duz!), etiketYerlesimi(e, adli!)];
        expect([sonra.kisaldi, sonra.dusen.filter((p) => p !== 'magaza')]).toEqual([once.kisaldi, once.dusen]);
        if (sonra.dusen.includes('magaza') || !e.magaza) expect(sonra.kutular).toEqual(once.kutular);
        else {
          expect(sonra.kutular.filter((k) => k.tur === 'magaza' && k.y === Math.min(...sonra.kutular.map((z) => z.y)))).toHaveLength(1);
          const ikiSatir = sonra.kutular.filter((k) => k.tur === 'ad').length > 1;
          const esik = ikiSatir ? (tur === 'urun' ? 7.5 : 6.35) : 5;
          expect(em(e, adli!)).toBeGreaterThanOrEqual(Math.min(Math.round(esik * nokta), em({ ...e, ad: '', nitelik: '', eskiFiyat: null }, duz!)));
        }
      }
  });

  it('örnek etiket 60 x 40’ta her anahtarla değişir, hiçbir parçası düşmez', () => {
    for (const nokta of [NOKTA_203, NOKTA_300] as const)
      for (const tur of ['urun', 'indirim'] as const) {
        const e = etiket(tur === 'urun' ? { eskiFiyat: null } : {});
        const duz = ozet(etiketCiz(e, olcu('60x40', nokta)));
        for (const [alan, varsayilan] of Object.entries(ETIKET_ALANLARI[tur])) {
          const o = olcu('60x40', nokta, { [tur]: { [alan]: !varsayilan } });
          expect(ozet(etiketCiz(e, o)), `${tur} ${alan}`).not.toBe(duz);
          expect(etiketYerlesimi(e, o).dusen).toEqual([]);
          // Bir etiketin ayarı öbürünü değiştirmez
          const obur = etiket(tur === 'urun' ? {} : { eskiFiyat: null });
          expect(ozet(etiketCiz(obur, o))).toBe(ozet(etiketCiz(obur, olcu('60x40', nokta))));
        }
      }
  });

  it.each([['40x30', NOKTA_203], ['50x30', NOKTA_203], ['40x30', NOKTA_300], ['50x30', NOKTA_300]] as const)('%s %s: haneler stok kodu için küçülmez ve kısalmaz; sığmayan kod düşer', (rulo, nokta) => {
    const [kapali, acik] = [olcu(rulo, nokta), olcu(rulo, nokta, { urun: { sku: true }, indirim: { sku: true } })];
    for (const eskiFiyat of [null, 1_299_000])
      for (const barkod of ['4006381333931', '96385074', '036000291452', 'ORN-0123', 'ORNEK-ABCDEFGH', 'X'.repeat(60)])
        for (const sku of ['A', 'ORN-42', 'ORN-0123', 'gjpq,(y)', 'ORNEK-URUN-CIFT-KISILIK-LACIVERT-200X220']) {
          const e = etiket({ eskiFiyat, barkod, sku });
          const [a, b] = [kapali, acik].map((o) => kutu(e, o, 'kod')!);
          expect([b!.yazilar, b!.en, kutu(e, acik, 'sku')?.yazilar[0]!.boy ?? a!.yazilar[0]!.boy], `${barkod} ${sku}`).toEqual([a!.yazilar, a!.en, a!.yazilar[0]!.boy]);
          expect(etiketYerlesimi(e, acik).barkod?.modul).toBe(etiketYerlesimi(e, kapali).barkod?.modul);
        }
    const dusen = (x: Partial<Etiket>) => [yazi(etiket(x), acik, 'sku'), etiketYerlesimi(etiket(x), acik).dusen];
    expect(dusen({ sku: 'ORN-42' })).toEqual(['ORN-42', []]);
    expect(dusen({ sku: 'ORNEK-URUN-CIFT-KISILIK-LACIVERT-200X220' })).toEqual([undefined, ['sku']]);
    // Barkodun kendisi olan kod ikinci kez yazılmaz, düştü de denmez
    expect(dusen({ barkod: 'ORN-42', sku: 'ORN-42' })).toEqual([undefined, []]);
    // Barkodsuz üründe kendi başına, ayarı kapalıyken de (bugünkü gibi)
    for (const o of [kapali, acik]) expect([yazi(etiket({ barkod: null }), o, 'kod'), yazi(etiket({ barkod: null }), o, 'sku')]).toEqual(['ORN-0123', undefined]);
  });

  it('barkodsuz indirim etiketi: çizgi, hane ve uyarı yok, 50 x 30’da fiyatın rakamları 8,1 mm; stok kodu açıksa kendi başına', () => {
    for (const nokta of [NOKTA_203, NOKTA_300] as const) {
      const [duz, etiketli] = [olcu('50x30', nokta), olcu('50x30', nokta, { indirim: { barkod: false } })];
      const e = etiket({ ad: 'Satin Stripe Duvet Cover Set Queen5' });
      const mm = (o: BaskiOlcusu) => Math.round(((em(e, o) * 0.73) / nokta) * 10) / 10;
      expect([mm(duz), mm(etiketli)]).toEqual([nokta === NOKTA_300 ? 7.6 : 7.5, 8.1]);
      expect(etiketYerlesimi(e, etiketli).kutular.map((k) => k.tur).sort()).toEqual(['ad', 'eski', 'fiyat', 'nitelik', 'rozet']);
      expect([etiketYerlesimi(e, etiketli).barkodNedeni, barkodSorunu('4006381333932', etiketli, 'indirim'), barkodSorunu('4006381333932', etiketli, 'urun')]).toEqual([null, null, 'saglama']);
      expect(yazi(e, olcu('50x30', nokta, { indirim: { barkod: false, sku: true } }), 'kod')).toBe('ORN-0123');
      // Ürün etiketinin barkodu bu ayarla kalkmaz
      expect(kutu({ ...e, eskiFiyat: null }, etiketli, 'barkod')).toBeDefined();
    }
  });

  it('yer daralınca sıra: önce indirim tutarının uzunu, sonra kısası, sonra yüzde; dar ruloda tutar sığmazsa adıyla düşer', () => {
    const hepsi: EtiketAlanlari = { indirim: { tasarruf: true, magaza: true } };
    const satir = (en: number) => {
      const o: BaskiOlcusu = { ...olcu('50x30', NOKTA_203, hepsi), rulo: { en, boy: 30, bosluk: 2 } };
      const e = etiket({ barkod: null, magaza: 'Example' });
      return [yazi(e, o, 'tasarruf'), yazi(e, o, 'rozet'), etiketYerlesimi(e, o).dusen];
    };
    expect([50, 44, 38, 25].map(satir)).toEqual([
      ['Save KES 1,948', '-15%', []],
      ['Save 1,948', '-15%', []],
      [undefined, '-15%', ['tasarruf']],
      [undefined, undefined, ['tasarruf', 'rozet']],
    ]);
    // Alçak ruloda renk ve ebattan önce mağazanın adı düşer
    const boyla = (boy: number) => etiketYerlesimi(etiket(), { ...olcu('50x30', NOKTA_203, hepsi), rulo: { en: 50, boy, bosluk: 2 } }).dusen;
    expect([30, 26, 23].map(boyla)).toEqual([[], ['magaza'], ['magaza', 'nitelik']]);
  });
});

describe('basılı iki fiyat, yüzde ve tutar birbirini tutar', () => {
  /** Etikette yazan tutar (kuruş), yazının kendisinden */
  const oku = (metin: string, para: ParaProfili) => paraBicimi(para).parse(metin.replace(/Save|indirim/, ''))!;
  const o = olcu('60x40', NOKTA_203, { indirim: { tasarruf: true } });

  it.each([['KES, kuruşsuz', KES], ['KES, kuruşlu', KES2], ['TRY, kuruşlu', TRY], ['TRY, kuruşsuz', TRY0]] as const)('%s', (_ad, para) => {
    // Tekrarlanabilir sayılar: her ölçekte tam ve kuruşlu fiyat
    let t = 12_345;
    const rast = (n: number) => (t = (t * 48_271) % 2_147_483_647) % n;
    let tutarsiz = 0;
    for (let i = 0; i < 1_500; i++) {
      const adim = i % 3 ? 100 : 1;
      const eski = (1 + rast([50, 900, 20_000][i % 3]!)) * adim + 1_000;
      const yeni = Math.max(1, eski - (1 + rast(Math.ceil(eski / adim))) * adim);
      const e = etiket({ para, fiyat: yeni, eskiFiyat: eski, nitelik: '', ad: 'A' });
      const [basiliEski, basiliYeni, yuzde, tutar] = (['eski', 'fiyat', 'rozet', 'tasarruf'] as const).map((k) => yazi(e, o, k));
      const [be, by] = [oku(basiliEski!, para), oku(basiliYeni!, para)];
      const kim = `${eski} ${yeni}: ${basiliEski} ${basiliYeni} ${yuzde} ${tutar}`;
      if (tutar) expect(oku(tutar, para), kim).toBe(be - by);
      else tutarsiz++;
      expect(yuzde, kim).toBe(etiketYuzdesi(be, by, 100 / 10 ** para.kesir) === null ? undefined : `-${etiketYuzdesi(be, by, 100 / 10 ** para.kesir)}%`);
    }
    // Kuruşlu yazılan parada iki fiyat hep tamdır, tutar hep yazar; kuruşsuz yazılanda yalnız tam birim olmayan fiyatlarda düşer
    if (para.kesir === 2) expect(tutarsiz).toBe(0);
    else expect(tutarsiz).toBeGreaterThan(0);
  });

  it('fark: basılı fiyatların farkı; indirimin yuvarlanmışından başkaysa ya da sıfırsa yazılmaz', () => {
    expect([etiketTasarrufu(1_299_000, 1_104_200, 0), etiketTasarrufu(129_90, 110_42, 2)]).toEqual([194_800, 19_48]);
    // 10,60 - 1,40 = 9,20 (9); basılı 11 ile 1'in farkı 10
    expect([etiketTasarrufu(10_60, 1_40, 0), etiketTasarrufu(10_60, 1_40, 2)]).toEqual([null, 9_20]);
    expect([etiketTasarrufu(10_40, 10_10, 0), etiketTasarrufu(10_00, 10_00, 2)]).toEqual([null, null]);
  });

  it('yazılar: uzunu ve kısası, para biçimi şubenin', () => {
    const satir = (x: Partial<Etiket>) => yazi(etiket(x), o, 'tasarruf');
    expect([satir({}), satir({ para: TRY }), satir({ para: TRY, fiyat: 110_42, eskiFiyat: 129_90 })]).toEqual(['Save KES 1,948', '₺1.948 indirim', '₺19,48 indirim']);
    expect(tutarYazilari(1_299_000, 1_104_200, TRY)).toEqual(['₺1.948 indirim', '1.948 indirim']);
  });
});

describe('barkod, bütün parçalar açıkken', () => {
  beforeAll(() => {
    const wasm = readFileSync(join(__dirname, '..', 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm'));
    prepareZXingModule({ overrides: { wasmBinary: Uint8Array.from(wasm).buffer } });
  });
  it.each(OLCULER)('%s: okuyucu tek barkod bulur, yanındaki stok kodu karışmaz', async (_ad, rulo, nokta) => {
    const o = olcu(rulo, nokta, { urun: { sku: true, magaza: true }, indirim: { sku: true, magaza: true, tasarruf: true } });
    for (const [barkod, beklenen] of [['4006381333931', /^EAN-?13 4006381333931$/], ['96385074', /^EAN-?8 96385074$/], ['ORN-01', /^Code ?128 ORN-01$/]] as const)
      for (const eskiFiyat of [null, 1_299_000]) {
        const r = etiketCiz(etiket({ barkod, eskiFiyat, sku: 'A-42' }), o);
        const data = new Uint8ClampedArray(r.width * r.height * 4).fill(255);
        for (let i = 0; i < r.width * r.height; i++) if (r.bits[Math.floor(i / r.width) * (r.width / 8) + ((i % r.width) >> 3)]! & (0x80 >> (i % r.width & 7))) data.fill(0, i * 4, i * 4 + 3);
        const okunan = await readBarcodes({ data, width: r.width, height: r.height, colorSpace: 'srgb' as const }, { tryHarder: true });
        expect(okunan.map((b) => `${b.format} ${b.text}`)).toEqual([expect.stringMatching(beklenen)]);
      }
  });
});
