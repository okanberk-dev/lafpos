import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProductDTO } from '../shared/types';
import { en } from '../shared/dil/en';
import { tr } from '../shared/dil/tr';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

// İstemci modülleri sunucu tsconfig'inde çözülmez (DOM yok): yol çalışma anında
interface SonEklenenModulu {
  SON_EKLENEN_EN_COK: number;
  SON_EKLENEN_GORUNEN: number;
  sonEklenenEkle: (liste: readonly string[], id: string) => string[];
  sonEklenenUrunler: (ids: readonly string[], urunler: readonly ProductDTO[]) => ProductDTO[];
}
const sonEklenen = () => import(/* @vite-ignore */ join(root, 'src/lib/sonEklenen.ts')) as Promise<SonEklenenModulu>;
interface CartModulu {
  useCart: {
    getState: () => {
      recent: string[];
      add: (orderId: string, line: { productId: string; size: 'S' | 'M' | 'L' | null; qty: number; options: { itemId: string }[]; note: string }) => void;
    };
  };
}
const cart = () => import(/* @vite-ignore */ join(root, 'src/lib/cart.ts')) as Promise<CartModulu>;

const urun = (id: string, extra: Partial<ProductDTO> = {}) => ({ id, name: id, active: true, hidden: false, extRemovedAt: null, ...extra }) as unknown as ProductDTO;

/**
 * Arama boşken son eklenenler (08-POS-ARASTIRMA §1 öneri 4, sahibin onayı 14 Aralık 2026): kasiyer arama kutusuna
 * dokununca altında bu cihazda son eklenen birkaç ürün çıkar (Toast). Sık kullanılanlar kategorisi kalır
 */
describe('Son eklenenler', () => {
  it('yeni eklenen başa geçer, aynı ürün ikinci kez yazılmaz, liste sınırlı', async () => {
    const { sonEklenenEkle, SON_EKLENEN_EN_COK } = await sonEklenen();
    expect(sonEklenenEkle([], 'a')).toEqual(['a']);
    expect(sonEklenenEkle(['a', 'b', 'c'], 'c')).toEqual(['c', 'a', 'b']);
    let l: string[] = [];
    for (let i = 0; i < SON_EKLENEN_EN_COK + 4; i++) l = sonEklenenEkle(l, `u${i}`);
    expect(l).toHaveLength(SON_EKLENEN_EN_COK);
    expect(l[0]).toBe(`u${SON_EKLENEN_EN_COK + 3}`);
  });

  it('gösterilen: satışta görünen ürünler, eklenme sırasıyla, en çok birkaç tane', async () => {
    const { sonEklenenUrunler, SON_EKLENEN_GORUNEN } = await sonEklenen();
    const urunler = [urun('a'), urun('b'), urun('gizli', { hidden: true }), urun('tukendi', { active: false }), urun('c')];
    // Menüden kalkan ya da POS'ta gizlenen düşer; tükenen kalır (soluk, dokunulmaz); bilinmeyen kimlik atlanır
    expect(sonEklenenUrunler(['c', 'yok', 'gizli', 'tukendi', 'a'], urunler).map((p) => p.id)).toEqual(['c', 'tukendi', 'a']);
    const cok = Array.from({ length: 10 }, (_, i) => urun(`x${i}`));
    expect(sonEklenenUrunler(cok.map((p) => p.id), cok)).toHaveLength(SON_EKLENEN_GORUNEN);
    expect(SON_EKLENEN_GORUNEN).toBeLessThanOrEqual(6);
  });

  it('sepete her ekleme cihazın son eklenenlerine yazılır', async () => {
    const { useCart } = await cart();
    useCart.getState().add('o1', { productId: 'cay', size: null, qty: 1, options: [], note: '' });
    useCart.getState().add('o2', { productId: 'su', size: null, qty: 2, options: [], note: '' });
    useCart.getState().add('o1', { productId: 'cay', size: null, qty: 1, options: [], note: '' });
    expect(useCart.getState().recent.slice(0, 2)).toEqual(['cay', 'su']);
  });

  it('şerit arama kutusunun altında, yalnız arama boşken; ekleme kartla aynı kural', () => {
    const src = read('src/pages/order/ProductPanel.tsx');
    expect(src).toContain('<SonEklenenler');
    expect(src).toMatch(/!q\.trim\(\)\s*&&\s*sonAcik/);
    // Şerit aramanın üstünde açılan kart (absolute): kapanınca ızgara kaymaz, kutudan çıkan ilk dokunuş karta ya da
    // sekmeye düşer (akışta olsaydı basışla bırakış farklı öğeye denk gelip tıklama kaybolurdu)
    const serit = src.slice(src.indexOf('function SonEklenenler'), src.indexOf('function TopSellers'));
    expect(serit).toMatch(/<section[^>]*className="[^"]*\babsolute\b[^"]*top-full/);
    expect(src).toContain("t('sonEklenen.baslik')");
    // Dokunuş aramanın odağını almaz: şerit kapanıp dokunuş boşa gitmez
    expect(src).toMatch(/onMouseDown=\{\(e\) => e\.preventDefault\(\)\}/);
    // Şerit açılırken sıra dondurulur: eklenen ürün parmağın altında yer değiştirmez
    expect(src).toContain('sonDondur');
  });

  it('sözlükte iki dilde', () => {
    expect(tr['sonEklenen.baslik']).toBe('Son eklenenler');
    expect(en['sonEklenen.baslik']).toBe('Recently added');
  });
});
