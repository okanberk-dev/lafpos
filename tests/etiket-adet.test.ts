import { describe, expect, it } from 'vitest';
import { KOPYA_EN_COK } from '@shared/etiket';
import { etiketSayisi } from '@shared/etiket-adet';

/** Stoktaki adetten etiket sayısı: kişiyi şaşırtacak bir sayı hiçbir üründen çıkmaz, 1 basılanın nedeni bellidir */
describe('adetten etiket sayısı', () => {
  it('bilinen artı adet kadar, en çok 100', () => {
    expect(etiketSayisi(1, null)).toEqual({ adet: 1, kopya: 1, not: null });
    expect(etiketSayisi(37, 'adet')).toEqual({ adet: 37, kopya: 37, not: null });
    expect(etiketSayisi(KOPYA_EN_COK, 'cift')).toEqual({ adet: 100, kopya: 100, not: null });
    expect(etiketSayisi(101, 'takim')).toEqual({ adet: 101, kopya: 100, not: 'cok' });
  });

  it('kaydı yok, sıfır, eksi: 1 etiket ve nedeni', () => {
    expect(etiketSayisi(null, null)).toEqual({ adet: null, kopya: 1, not: 'bilinmiyor' });
    expect(etiketSayisi(0, null)).toEqual({ adet: 0, kopya: 1, not: 'sifir' });
    expect(etiketSayisi(-3, null)).toEqual({ adet: -3, kopya: 1, not: 'eksi' });
  });

  it('metreyle ve kiloyla satılan ürün adedi ne olursa olsun 1 etiket', () => {
    for (const birim of ['metre', 'kg']) for (const adet of [null, -2, 0, 48, 400]) expect(etiketSayisi(adet, birim)).toEqual({ adet, kopya: 1, not: 'olculu' });
  });
});
