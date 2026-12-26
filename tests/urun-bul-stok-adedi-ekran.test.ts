import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { etkinDiliKur } from '@shared/dil';
import { paraAyarla, tl } from '@shared/money';
import type { ProductDTO } from '@shared/types';
import { useDil } from '../src/lib/dil';

/**
 * "Ürün bul" sonucunun satırında stok adedi (KS35; S-03): AramaSonucSatiri `adet` verilince fiyatın altında "Stok: n"
 * ("On hand: n"), eksi bakiye Yönetim › Stok'taki gibi U+2212 ile, sıfır ve eksi uyarı renginde; `adet` yokken satır adetsiz
 * çizimin aynısı. Satış ekranı adedi yalnız sunucunun `stock`'undan alır (uç tests/urun-bul-stok-adedi.test.ts)
 */
const root = join(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  paraAyarla(null);
});

const YASTIK = { id: 'P1', name: 'Cotton Pillow', price: 189_000, active: true, hidden: false, sku: 'PIL-WHT-5070', barcode: '6001234500012', attributes: [{ name: 'Colour', value: 'White' }] } as unknown as ProductDTO;
const TUKENDI = { ...YASTIK, id: 'P2', active: false } as ProductDTO;

async function ciz(p: ProductDTO, adet?: number, secik = false) {
  const { AramaSonucSatiri } = await load('src/pages/order/perakende/AramaSonucu.tsx');
  return renderToStaticMarkup(createElement(AramaSonucSatiri, { p, secik, adet, onSec: () => undefined })).replaceAll('<!-- -->', '');
}
const yazi = (html: string) => html.replace(/<[^>]+>/g, '\n').split('\n').map((s) => s.trim()).filter(Boolean);

describe('AramaSonucSatiri', () => {
  it('adet verilince fiyatın altında; sıfır ve eksi uyarı renginde, eksi U+2212 ile', async () => {
    expect(yazi(await ciz(YASTIK, 7))).toEqual(['Cotton Pillow', 'White · PIL-WHT-5070 · 6001234500012', '₺1.890,00', 'Stok: 7']);
    expect(await ciz(YASTIK, 7)).toContain('<span class="tabular block text-xs text-muted">Stok: 7</span>');
    expect(await ciz(YASTIK, 0)).toContain('<span class="tabular block text-xs text-[var(--admin-danger-ink)]">Stok: 0</span>');
    expect(yazi(await ciz(TUKENDI, -2))).toEqual(['Cotton Pillow', 'White · PIL-WHT-5070 · 6001234500012', 'Tükendi', '₺1.890,00', 'Stok: −2']);
  });

  it('İngilizce mağazada şubenin parasıyla ve İngilizce; Türkçe harf yok', async () => {
    dilde('en');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const t = yazi(await ciz(TUKENDI, 12));
    expect(t).toEqual(['Cotton Pillow', 'White · PIL-WHT-5070 · 6001234500012', 'Sold out', tl(189_000), 'On hand: 12']);
    expect(t.join(' ')).not.toMatch(/[çğıöşüÇĞİÖŞÜ]|Stok/);
  });

  it('adet yokken adet satırı yok, fiyat düğmenin son öğesi (adetsiz çizim)', async () => {
    const html = await ciz(YASTIK, undefined, true);
    expect(yazi(html)).toEqual(['Cotton Pillow', 'White · PIL-WHT-5070 · 6001234500012', '₺1.890,00']);
    expect(html).toMatch(/<span class="tabular shrink-0 text-sm font-semibold">₺1\.890,00<\/span><\/button><\/li>$/);
    expect(html).toContain('aria-current="true"');
  });

  it('ürün özeti kısaltılmaz, sığmazsa alt satıra iner (KS37; 320 px telefonda da tamamı okunur)', async () => {
    for (const html of [await ciz(YASTIK), await ciz(YASTIK, 7)]) {
      expect(html).toContain('<span class="block text-xs text-muted [overflow-wrap:anywhere]">White · PIL-WHT-5070 · 6001234500012</span>');
      expect(html).not.toMatch(/truncate text-xs/);
    }
    // Özetsiz üründe satır yok
    expect(await ciz({ ...YASTIK, sku: null, barcode: null, attributes: [] } as unknown as ProductDTO)).not.toContain('text-xs text-muted');
  });

  it('son bilinen yer özetin altında, kırılarak; iki dilde; yeri olmayan ürünün satırı eskisinin aynısı', async () => {
    const yerli = { ...YASTIK, shelf: 'Raf 3 · Arka depo: R1, R4' } as ProductDTO;
    const satir = '<span class="block text-xs text-muted [overflow-wrap:anywhere]">Son bilinen yeri: Raf 3 · Arka depo: R1, R4</span>';
    for (const adet of [undefined, 7]) {
      const html = await ciz(yerli, adet);
      // Yer dışında hiçbir şey değişmez: fiyat, adet, düğme ve sınıflar aynı
      expect(html.replace(satir, '')).toBe(await ciz(YASTIK, adet));
      expect(html).toContain(`6001234500012</span>${satir}</span>`);
    }
    expect(yazi(await ciz(yerli))).toEqual(['Cotton Pillow', 'White · PIL-WHT-5070 · 6001234500012', 'Son bilinen yeri: Raf 3 · Arka depo: R1, R4', '₺1.890,00']);
    // Özetsiz üründe adın altında; 120 harf kesilmeden yazılır
    const uzun = `Raf ${'9'.repeat(116)}`;
    expect(yazi(await ciz({ ...YASTIK, sku: undefined, barcode: null, attributes: undefined, shelf: uzun } as ProductDTO))).toEqual(['Cotton Pillow', `Son bilinen yeri: ${uzun}`, '₺1.890,00']);
    dilde('en');
    expect(yazi(await ciz({ ...YASTIK, shelf: 'Shelf 3' } as ProductDTO))).toContain('Last known location: Shelf 3');
  });

  it('satış ekranı adedi yalnız sunucunun stock alanından verir', () => {
    const src = readFileSync(join(root, 'src/pages/order/perakende/PerakendeSatis.tsx'), 'utf8');
    expect(src).toContain('adet={sonuc.stock?.[p.id]}');
    expect(src).toContain('stock: r.stock');
  });
});
