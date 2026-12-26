import { join } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type FC, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { en, etkinDiliKur, tr } from '@shared/dil';
import { paraAyarla, tl } from '@shared/money';
import type { OrderDTO, OrderItemDTO, ProductDTO } from '@shared/types';
import { useDil } from '../src/lib/dil';

/**
 * Mağaza satışında aynı grubun öbür renk ve ebatları (KS16; KP-15b): satır penceresinin düğmesi (SatirPenceresi `onGrup`) ve
 * grubun penceresi (GrupPenceresi). Düğme yalnız ürünün grup kodu varken (PerakendeSatis `onGrup`'u o zaman verir); pencere
 * grubun ürünlerini niteliği, stok kodu ve fiyatıyla, satırdaki ürünü işaretli, Tükendi olanı durumuyla çizer. Metinler
 * sözlükten (`perakende.grup*`), İngilizcede Türkçe harf yok.
 *
 * Uç tests/urun-grubu.test.ts'te; tarayıcıda e2e/perakende.mjs `grupAkisi` (320 px telefon ve bilgisayar, İngilizce kasa).
 */
const root = join(__dirname, '..');
// Bileşen yol değişkeniyle yüklenir: testlerin tsconfig'i JSX ve DOM tiplerini derlemez
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = (p: string): Promise<any> => import(/* @vite-ignore */ join(root, p));

vi.mock('../src/components/ui/Modal', async () => {
  const { CloseButton } = (await import(/* @vite-ignore */ `${__dirname}/../src/components/ui/Button.tsx`)) as { CloseButton: FC<{ onClick: () => void }> };
  return {
    Modal: ({ open = true, title, subtitle, footer, children, hideClose, onClose }: { open?: boolean; title?: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode; hideClose?: boolean; onClose: () => void }) =>
      open ? createElement('div', { role: 'dialog' }, createElement('h2', null, title), subtitle ? createElement('p', null, subtitle) : null, hideClose ? null : createElement(CloseButton, { onClick: onClose }), children, footer) : null,
  };
});

const dilde = (dil: 'tr' | 'en') => {
  etkinDiliKur(dil);
  useDil.setState({ dil });
};
afterEach(() => {
  dilde('tr');
  paraAyarla(null);
});

const urun = (id: string, name: string, price: number, renk: string, ebat: string, sku: string, active = true) =>
  ({ id, name, price, active, hidden: false, sku, groupCode: 'THR-WOOL', attributes: [{ name: 'Colour', value: renk }, { name: 'Size', value: ebat }] }) as unknown as ProductDTO;
const GRI = urun('P1', 'Wool Throw Grey 130x170', 349_000, 'Grey', '130x170', 'THR-GRY-130');
const HARDAL = urun('P2', 'Wool Throw Mustard 150x200', 429_000, 'Mustard', '150x200', 'THR-MUS-150', false);
const GRUP = { kod: 'THR-WOOL', urunId: 'P1', ad: 'Wool Throw Grey 130x170' };

/** Sunucu çizimi; `<!-- -->` (iki metin düğümünün arası, yalnız sunucu çiziminde) düşer */
const ciz = (el: ReactNode, veri?: (qc: QueryClient) => void) => {
  const qc = new QueryClient();
  qc.setQueryData(['bootstrap'], { settings: { voidReasons: [], discountReasons: [] } });
  veri?.(qc);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client: qc }, el)).replaceAll('<!-- -->', '');
};
/** Görünen metin ve erişilebilir adlar */
const yazi = (html: string) => [...html.matchAll(/(?:aria-label|title|placeholder)="([^"]*)"/g)].map((m) => m[1]!).concat(html.replace(/<[^>]+>/g, '\n').split('\n')).map((s) => s.trim()).filter(Boolean);

async function grupCiz(yanit?: { products: ProductDTO[]; more: boolean }) {
  const { GrupPenceresi } = await load('src/pages/order/perakende/GrupPenceresi.tsx');
  return ciz(createElement(GrupPenceresi, { grup: GRUP, onClose: () => undefined, onSec: () => undefined }), (qc) => yanit && qc.setQueryData(['urun-grubu', GRUP.kod], yanit));
}

async function satirCiz(onGrup?: () => void, ek: Record<string, unknown> = {}) {
  const { SatirPenceresi } = await load('src/pages/order/perakende/SatirPenceresi.tsx');
  const item = { id: 'I1', name: GRI.name, qty: 1, paidQty: 0, unitPrice: GRI.price, discount: 0, complimentary: false, optionsText: '' } as unknown as OrderItemDTO;
  const order = { id: 'O1' } as unknown as OrderDTO;
  const kimlikli = <T,>(fn: () => Promise<T>) => fn();
  return ciz(createElement(SatirPenceresi, { order, item, kip: 'ana', onClose: () => undefined, act: async () => null, kimlikli, ...(onGrup ? { onGrup } : {}), ...ek }));
}

describe('sözlük (KS16)', () => {
  const ANAHTARLAR = ['perakende.grupAc', 'perakende.grupAcIpucu', 'perakende.grupBaslik', 'perakende.grupSatirdaki', 'perakende.grupYok', 'perakende.grupHata', 'perakende.grupDahaFazla'] as const;
  it('yedi anahtar iki dilde; İngilizcesinde Türkçe harf yok, başlıklar noktasız', () => {
    for (const k of ANAHTARLAR) {
      expect(tr[k], k).toBeTruthy();
      expect(en[k], k).toBeTruthy();
      expect(en[k], k).not.toMatch(/[çğıöşüÇĞİÖŞÜ]/);
      expect(tr[k], k).not.toMatch(/\.$/);
      expect(en[k], k).not.toMatch(/\.$/);
    }
    expect(tr['perakende.grupAc']).toBe('Öbür renk ve ebatlar');
    expect(en['perakende.grupAc']).toBe('Other colours and sizes');
  });
});

describe('satır penceresi', () => {
  it('ürünün grubu varsa "Öbür renk ve ebatlar" düğmesi; yoksa pencere eskisi gibi (düğme yok)', async () => {
    const var_ = await satirCiz(() => undefined);
    const yok = await satirCiz();
    expect(yazi(var_)).toEqual(expect.arrayContaining(['Öbür renk ve ebatlar', 'Aynı ürünün başka seçeneklerini fiyatıyla gösterir', 'Satırı sil']));
    expect(yok).not.toContain('Öbür renk ve ebatlar');
    // Düğme eklenince pencerenin geri kalanı değişmez: düğmesiz çizim, düğmeli çizimden düğme çıkarılınca kalanla aynı
    const dugme = var_.match(/<button[^>]*>(?:(?!<\/button>).)*Öbür renk ve ebatlar(?:(?!<\/button>).)*<\/button>/s)?.[0];
    expect(dugme).toBeTruthy();
    expect(var_.replace(dugme!, '')).toBe(yok);
  });

  it('İngilizce: düğme ve ipucu İngilizce', async () => {
    dilde('en');
    expect(yazi(await satirCiz(() => undefined))).toEqual(expect.arrayContaining(['Other colours and sizes', 'Shows this product’s other options with their prices']));
  });
});

describe('satır penceresinde son bilinen yer', () => {
  it('yer biliniyorsa düğmelerin üstünde tek satır; bilinmiyorsa pencere eskisinin aynısı; indirim ve silme adımında yok', async () => {
    const yok = await satirCiz(() => undefined);
    const satir = '<p class="px-1 text-sm text-muted [overflow-wrap:anywhere]">Son bilinen yeri: Raf 3 · Arka depo: R1</p>';
    const var_ = await satirCiz(() => undefined, { yer: 'Raf 3 · Arka depo: R1' });
    expect(var_).toContain(satir);
    expect(var_.indexOf(satir)).toBeLessThan(var_.indexOf('Öbür renk ve ebatlar'));
    expect(var_.replace(satir, '')).toBe(yok);
    expect(await satirCiz(() => undefined, { yer: undefined })).toBe(yok);
    for (const kip of ['sil', 'indirim']) expect(await satirCiz(undefined, { kip, yer: 'Raf 3' }), kip).not.toContain('Raf 3');
    dilde('en');
    expect(yazi(await satirCiz(undefined, { yer: 'Shelf 3' }))).toContain('Last known location: Shelf 3');
  });
});

describe('grubun penceresi', () => {
  it('ürünler niteliği, stok kodu ve fiyatıyla; satırdaki ürün işaretli, Tükendi durumuyla', async () => {
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const html = await grupCiz({ products: [GRI, HARDAL], more: false });
    const y = yazi(html);
    expect(y).toEqual(expect.arrayContaining(['Öbür renk ve ebatlar', GRI.name, 'Grey · 130x170 · THR-GRY-130', 'Satırdaki', tl(349_000), HARDAL.name, 'Mustard · 150x200 · THR-MUS-150', 'Tükendi', tl(429_000)]));
    // Dar ekranda kısalan ad ve özetin tamamı title'da
    expect(html).toContain(`title="${HARDAL.name}"`);
    expect(html).toContain('title="Mustard · 150x200 · THR-MUS-150"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html.match(/<button/g)!.length).toBe(3); // iki ürün ve Kapat
    expect(y).not.toContain('Daha fazlası var: ürünü arayın');
  });

  it('fazlası varsa not; yanıt gelmeden yükleniyor, liste yok', async () => {
    expect(yazi(await grupCiz({ products: [GRI, HARDAL], more: true }))).toContain('Daha fazlası var: ürünü arayın');
    const bekleyen = await grupCiz();
    expect(bekleyen).toContain('role="status"');
    expect(bekleyen).not.toContain('<ul');
  });

  it('grupta yalnız satırdaki ürün varsa (ya da hiç yoksa) liste yerine açıklama', async () => {
    for (const products of [[GRI], []]) {
      const html = await grupCiz({ products, more: false });
      expect(yazi(html)).toContain('Bu ürünün satışta başka rengi ya da ebadı yok');
      expect(html).not.toContain('<ul');
    }
  });

  it('İngilizce: Türkçe harf ve sözcük yok', async () => {
    dilde('en');
    paraAyarla({ paraBirimi: 'KES', yerel: 'en-KE', kesir: 0 });
    const y = yazi(await grupCiz({ products: [GRI, HARDAL], more: true }));
    expect(y).toEqual(expect.arrayContaining(['Other colours and sizes', 'On this line', 'Sold out', 'There are more: search for the product']));
    expect(y.filter((s) => /[çğıöşüÇĞİÖŞÜ]/.test(s))).toEqual([]);
    expect(yazi(await grupCiz({ products: [GRI], more: false }))).toContain('No other colour or size of this product is on sale');
  });

  it('grup verilmezse hiçbir şey çizmez', async () => {
    const { GrupPenceresi } = await load('src/pages/order/perakende/GrupPenceresi.tsx');
    expect(ciz(createElement(GrupPenceresi, { grup: null, onClose: () => undefined, onSec: () => undefined }))).toBe('');
  });
});
