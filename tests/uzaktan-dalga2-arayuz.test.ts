import { describe, expect, it } from 'vitest';
import { gorselGecerli, gorselSecenekleri, subeAnahtari, type UrunSatiri, yanYanaSatirlar } from '../src/pages/kontrol/yardimci';

/**
 * Uzaktan dalga 2'nin ekran yardımcıları (src/pages/kontrol/yardimci.ts): şubeler yan yana eşleşmesi (şubeler karışmaz:
 * kasada açılmış ürün yalnız kendi kasasında) ve ürün görselinin seçenekleri (yalnız laffogato.net)
 */
const urun = (o: Partial<UrunSatiri> & { id: string; ad: string }): UrunSatiri => ({ kategoriId: 'k', kategori: 'Kahve', fiyat: 10000, fiyatL: null, satista: true, site: false, extSource: null, extId: null, ...o });
const TUZLA = 't'.repeat(24);
const MARINA = 'm'.repeat(24);

describe('şubeler yan yana', () => {
  it('eşleşme anahtarı: site kimliği, panel kimliği; kasada açılmış ürün kasaya bağlı', () => {
    expect(subeAnahtari(urun({ id: 'p1', ad: 'Latte', extSource: 'laffogato', extId: 'latte', siteMenuId: 'latte' }), TUZLA)).toBe('s:latte');
    expect(subeAnahtari(urun({ id: 'p2', ad: 'Çay', extSource: 'panel', extId: '211' }), TUZLA)).toBe('p:211');
    expect(subeAnahtari(urun({ id: 'p3', ad: 'Simit' }), TUZLA)).toBe(`k:${TUZLA}:p3`);
    expect(subeAnahtari(urun({ id: 'p3', ad: 'Simit' }), MARINA)).not.toBe(subeAnahtari(urun({ id: 'p3', ad: 'Simit' }), TUZLA));
  });

  it('aynı ürün tek satırda iki şubeyle; kasada açılmış aynı adlı ürünler ayrı satır; sıra ilk kasanınki, ötekiler sona', () => {
    const t = [urun({ id: 'a', ad: 'Latte', siteMenuId: 'latte', extSource: 'laffogato', extId: 'latte' }), urun({ id: 'b', ad: 'Simit' })];
    const m = [urun({ id: 'x', ad: 'Simit' }), urun({ id: 'y', ad: 'Latte', siteMenuId: 'latte', extSource: 'laffogato', extId: 'latte', fiyat: 11000 }), urun({ id: 'z', ad: 'Tost', extSource: 'panel', extId: '9' })];
    const r = yanYanaSatirlar([
      { kasa: TUZLA, urunler: t },
      { kasa: MARINA, urunler: m },
    ]);
    expect(r.map((x) => x.ad)).toEqual(['Latte', 'Simit', 'Simit', 'Tost']);
    expect(Object.keys(r[0]!.urunler)).toEqual([TUZLA, MARINA]);
    expect(r[0]!.urunler[MARINA]!.fiyat).toBe(11000);
    expect(Object.keys(r[1]!.urunler)).toEqual([TUZLA]);
    expect(Object.keys(r[2]!.urunler)).toEqual([MARINA]);
  });
});

describe('ürün görseli', () => {
  it('yalnız https://laffogato.net adresi geçerli', () => {
    expect(gorselGecerli('https://laffogato.net/img/latte.webp')).toBe(true);
    expect(gorselGecerli('http://laffogato.net/img/latte.webp')).toBe(false);
    expect(gorselGecerli('https://laffogato.net.kotu.test/a.png')).toBe(false);
    expect(gorselGecerli('https://ornek.test/a.png')).toBe(false);
    expect(gorselGecerli('javascript:alert(1)')).toBe(false);
    expect(gorselGecerli(null)).toBe(false);
  });

  it('seçenekler: menüdeki geçerli görseller adresiyle bir kez, ürünün kendi görseli hariç, ada göre, sınırlı', () => {
    const u = [
      urun({ id: '1', ad: 'Latte', gorsel: 'https://laffogato.net/a.webp' }),
      urun({ id: '2', ad: 'Americano', gorsel: 'https://laffogato.net/b.webp' }),
      urun({ id: '3', ad: 'Latte buzlu', gorsel: 'https://laffogato.net/a.webp' }),
      urun({ id: '4', ad: 'Dış', gorsel: 'https://ornek.test/c.webp' }),
      urun({ id: '5', ad: 'Görselsiz', gorsel: null }),
    ];
    expect(gorselSecenekleri(u, null)).toEqual([
      { adres: 'https://laffogato.net/b.webp', ad: 'Americano' },
      { adres: 'https://laffogato.net/a.webp', ad: 'Latte' },
    ]);
    expect(gorselSecenekleri(u, 'https://laffogato.net/b.webp').map((x) => x.ad)).toEqual(['Latte']);
    expect(gorselSecenekleri(u, null, 1)).toHaveLength(1);
  });
});
